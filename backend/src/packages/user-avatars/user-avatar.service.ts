import {
  ACCOUNT_AVATAR_TYPES,
  AccountErrorCode,
  type AccountAvatarType,
  AccountRule,
} from "@shared/index";
import { UserAvatarError } from "./libs/exceptions/exceptions";
import { toSafeLogEntry } from "~/libs/helpers/helpers";
import {
  AttachmentStorageError,
  type IAttachmentStorage,
  detectAttachmentType,
  readImageDimensions,
} from "~/libs/packages/attachment-storage/attachment-storage";
import {
  type Database,
  type DatabaseExecutor,
} from "~/libs/packages/database/database";
import {
  type UserAvatarRepository,
  type UserAvatarRow,
} from "~/packages/users/users";

type Constructor = {
  database: Pick<Database, "transaction">;
  repository: Pick<
    UserAvatarRepository,
    "delete" | "findStorageKey" | "findVisible" | "lock" | "upsert"
  >;
  // The avatars' own storage, under `<ATTACHMENTS_DIR>/avatars`, which the
  // attachment sweeper never lists (ADR-0024, decision 9).
  storage: Pick<IAttachmentStorage, "delete" | "read" | "write">;
};

// A picture the server has read whole and checked, not yet stored.
type AvatarUpload = {
  bytes: Uint8Array;
  contentType: AccountAvatarType;
};

type UploadRequest = {
  body: null | ReadableStream<Uint8Array>;
  // Null when the request had no Content-Length.
  contentLength: null | number;
  // A Content-Length that is not a count of bytes, found by the controller.
  lengthError: null | UserAvatarError;
};

const isAvatarType = (value: string): value is AccountAvatarType =>
  (ACCOUNT_AVATAR_TYPES as readonly string[]).includes(value);

// Reads the body whole, refusing it once it passes `maxBytes`: an avatar is
// at most 512 KiB, so it is checked in memory before any byte reaches the
// disk.
const readWithin = async (
  body: null | ReadableStream<Uint8Array>,
  maxBytes: number,
): Promise<Uint8Array> => {
  if (body === null) {
    return new Uint8Array(0);
  }

  const reader = body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;

  for (;;) {
    let chunk: Awaited<ReturnType<typeof reader.read>>;

    try {
      chunk = await reader.read();
    } catch {
      // The request's body ended badly (the client left).
      throw new UserAvatarError("bad-length");
    }

    if (chunk.done) {
      break;
    }

    size += chunk.value.byteLength;

    if (size > maxBytes) {
      await reader.cancel().catch(() => {});

      throw new UserAvatarError(AccountErrorCode.AVATAR_TOO_LARGE);
    }

    parts.push(chunk.value);
  }

  const bytes = new Uint8Array(size);
  let at = 0;

  for (const part of parts) {
    bytes.set(part, at);
    at += part.byteLength;
  }

  return bytes;
};

// A user's own avatar (ADR-0024, decision 9): the picture the browser cropped
// and encoded, checked again here by its bytes (PNG, JPEG or WebP, at most
// 512 KiB and 1024 px a side; no decoding), stored as one file per user.
class UserAvatarService {
  private readonly database: Constructor["database"];

  private readonly repository: Constructor["repository"];

  private readonly storage: Constructor["storage"];

  public constructor({ database, repository, storage }: Constructor) {
    this.database = database;
    this.repository = repository;
    this.storage = storage;
  }

  // Reads and checks an upload, writing nothing: 400 for a Content-Length
  // that is not a count or does not match the body, 411 without one, 413
  // (`avatar-too-large`) past the limit, by the header before any byte is
  // read, 422 (`invalid-avatar`) for anything but a PNG, JPEG or WebP whose
  // size its header gives, 422 (`avatar-dimensions`) past 1024 px a side.
  public async readUpload({
    body,
    contentLength,
    lengthError,
  }: UploadRequest): Promise<AvatarUpload> {
    if (lengthError !== null) {
      throw lengthError;
    }

    if (contentLength === null) {
      throw new UserAvatarError("length-required");
    }

    if (contentLength > AccountRule.AVATAR_MAX_BYTES) {
      throw new UserAvatarError(AccountErrorCode.AVATAR_TOO_LARGE);
    }

    const bytes = await readWithin(body, AccountRule.AVATAR_MAX_BYTES);

    if (bytes.byteLength !== contentLength) {
      throw new UserAvatarError("bad-length");
    }

    const { contentType } = detectAttachmentType(bytes);

    if (!isAvatarType(contentType)) {
      throw new UserAvatarError(AccountErrorCode.INVALID_AVATAR);
    }

    const dimensions = readImageDimensions(contentType, bytes);

    if (dimensions === null) {
      throw new UserAvatarError(AccountErrorCode.INVALID_AVATAR);
    }

    if (
      dimensions.width > AccountRule.AVATAR_MAX_SIDE ||
      dimensions.height > AccountRule.AVATAR_MAX_SIDE
    ) {
      throw new UserAvatarError(AccountErrorCode.AVATAR_DIMENSIONS);
    }

    return { bytes, contentType };
  }

  // Stores a checked upload as the user's avatar and answers its version: a
  // new file, then the row (in a transaction, under the user's avatar lock;
  // the file is renamed into place before the commit), then the old file
  // goes. A failure before the commit leaves neither the new file nor a row;
  // a failed delete of the old file leaves an orphan in `avatars/`, which
  // nothing collects (ADR-0024, decisions 9 and 14).
  public async save(
    userId: string,
    { bytes, contentType }: AvatarUpload,
  ): Promise<number> {
    const staged = await this.storage.write(
      crypto.randomUUID(),
      new Blob([bytes]).stream(),
      { maxBytes: bytes.byteLength },
    );

    let result: Awaited<ReturnType<Constructor["repository"]["upsert"]>>;

    try {
      result = await this.database.transaction(async (executor) => {
        await this.repository.lock(userId, executor);

        const written = await this.repository.upsert(
          {
            contentType,
            sha256: staged.sha256,
            sizeBytes: staged.size,
            storageKey: staged.key,
            userId,
          },
          executor,
        );

        await staged.commit();

        return written;
      });
    } catch (error) {
      await staged.discard();
      // Renamed before a commit that failed: the file has no row.
      await this.storage.delete(staged.key).catch(() => {});

      throw error;
    }

    if (result.previousStorageKey !== null) {
      await this.deleteFile(result.previousStorageKey);
    }

    return result.version;
  }

  // Removes the user's avatar: the row, then the file. Nothing to remove is
  // no error.
  public async remove(userId: string): Promise<void> {
    const key = await this.database.transaction(async (executor) => {
      await this.repository.lock(userId, executor);

      return await this.repository.delete(userId, executor);
    });

    if (key !== null) {
      await this.deleteFile(key);
    }
  }

  // Inside the account deletion's transaction (ADR-0024, decision 11): takes
  // the user's avatar lock, so an upload still running either commits first
  // or waits and then fails on the deleted user, and answers the key of the
  // file to delete after the commit.
  public async lockStorageKey(
    userId: string,
    executor: DatabaseExecutor,
  ): Promise<null | string> {
    await this.repository.lock(userId, executor);

    return await this.repository.findStorageKey(userId, executor);
  }

  // The row of `userId`'s avatar as `viewerId` may read it (ADR-0024,
  // decision 9): their own, or someone's they share a document not in Trash
  // or a space with now. Anyone else, and a user with no avatar, get one
  // 404, checked on every request.
  public async find({
    userId,
    viewerId,
  }: {
    userId: string;
    viewerId: string;
  }): Promise<UserAvatarRow> {
    const row = await this.repository.findVisible({ userId, viewerId });

    if (row === null) {
      throw new UserAvatarError("not-found");
    }

    return row;
  }

  // The file of a row; a row whose file is gone is a missing avatar.
  public async read(row: UserAvatarRow): Promise<ReadableStream<Uint8Array>> {
    try {
      return await this.storage.read(row.storageKey);
    } catch (error) {
      if (
        error instanceof AttachmentStorageError &&
        error.kind === "not-found"
      ) {
        throw new UserAvatarError("not-found");
      }

      throw error;
    }
  }

  // After a commit: a failure is logged (ids and codes only) and changes no
  // answer.
  public async deleteFile(key: string): Promise<void> {
    try {
      await this.storage.delete(key);
    } catch (error) {
      console.error("avatar file not deleted", toSafeLogEntry(error));
    }
  }
}

export { type AvatarUpload, UserAvatarService };
