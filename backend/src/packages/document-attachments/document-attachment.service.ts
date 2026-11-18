import {
  AttachmentErrorCode,
  AttachmentLimit,
  DocumentAccess,
  type AttachmentDto,
  type AttachmentListResponseDto,
} from "@shared/index";
import { DocumentAttachmentEntity } from "./document-attachment.entity";
import { type DocumentAttachmentRepository } from "./document-attachment.repository";
import { DocumentAttachmentError } from "./libs/exceptions/exceptions";
import {
  createUploadInspector,
  sanitizeAttachmentName,
} from "./libs/helpers/helpers";
import { type AttachmentAccess, type AttachmentRow } from "./libs/types/types";
import { toSafeLogEntry } from "~/libs/helpers/helpers";
import {
  AttachmentStorageError,
  type IAttachmentStorage,
  type IStagedAttachment,
} from "~/libs/packages/attachment-storage/attachment-storage";
import { TokenBucket } from "~/libs/packages/token-bucket/token-bucket";

type Actor = { documentId: string; userId: string };
type Constructor = {
  now?: () => number;
  repository: DocumentAttachmentRepository;
  storage: IAttachmentStorage;
};

// A bucket full again after a minute is the same as none: idle ones go.
const BUCKET_IDLE_MS = 60_000;
const RETRY_AFTER_SECONDS = Math.ceil(60 / AttachmentLimit.WRITES_PER_MINUTE);

const isWriter = (access: AttachmentAccess): boolean =>
  access.access === DocumentAccess.OWNER ||
  access.access === DocumentAccess.EDITOR;

const requireWriter = (access: AttachmentAccess): void => {
  if (!isWriter(access)) throw new DocumentAttachmentError("forbidden");
};

class DocumentAttachmentService {
  private readonly buckets = new Map<
    string,
    { bucket: TokenBucket; usedAt: number }
  >();

  private readonly now: () => number;

  private readonly repository: DocumentAttachmentRepository;

  private readonly storage: IAttachmentStorage;

  private sweptAt: number;

  public constructor({ now = Date.now, repository, storage }: Constructor) {
    this.now = now;
    this.repository = repository;
    this.storage = storage;
    this.sweptAt = now();
  }

  public async list({
    documentId,
    userId,
  }: Actor): Promise<AttachmentListResponseDto> {
    return await this.repository.withAccess(
      { documentId, userId },
      async (_access, repository) => ({
        items: (await repository.list(documentId)).map((row) =>
          DocumentAttachmentEntity.initialize(row).toObject(),
        ),
      }),
    );
  }

  // The row, after the access check of the document in the address. The
  // bytes come from `read`, once the caller has decided it needs them (a
  // matching `If-None-Match` does not).
  public async find({
    attachmentId,
    documentId,
    userId,
  }: Actor & { attachmentId: string }): Promise<AttachmentRow> {
    return await this.repository.withAccess(
      { documentId, userId },
      async (_access, repository) => {
        const row = await repository.find({ attachmentId, documentId });

        if (row === null) throw new DocumentAttachmentError("not-found");

        return row;
      },
    );
  }

  public async read(row: AttachmentRow): Promise<ReadableStream<Uint8Array>> {
    try {
      return await this.storage.read(row.storageKey);
    } catch (error) {
      // A row whose file is gone is a missing attachment for the client.
      if (error instanceof AttachmentStorageError) {
        throw new DocumentAttachmentError(
          error.kind === "not-found"
            ? "not-found"
            : AttachmentErrorCode.STORAGE_UNAVAILABLE,
        );
      }

      throw error;
    }
  }

  // The order of refusals is ADR-0022's (decision 8): access (404, 403),
  // the write limiter (429), the length header (411, 413), the name and the
  // body (413, 422), then the limits under the locks (409), then the disk.
  public async upload({
    body,
    contentLength,
    documentId,
    lengthError,
    nameHeader,
    userId,
  }: Actor & {
    body: null | ReadableStream<Uint8Array>;
    // Null when the request had no usable Content-Length.
    contentLength: null | number;
    // A Content-Length that is not a count of bytes, found by the controller.
    lengthError?: DocumentAttachmentError | null;
    nameHeader: null | string | undefined;
  }): Promise<AttachmentDto> {
    await this.repository.withAccess({ documentId, userId }, async (access) => {
      requireWriter(access);
    });
    this.takeWriteToken(userId);

    if (lengthError !== null && lengthError !== undefined) throw lengthError;

    if (contentLength === null) {
      throw new DocumentAttachmentError("length-required");
    }

    if (contentLength > AttachmentLimit.FILE_MAX_BYTES) {
      throw new DocumentAttachmentError(AttachmentErrorCode.FILE_TOO_LARGE);
    }

    const name = sanitizeAttachmentName(nameHeader);

    if (name === null) {
      throw new DocumentAttachmentError(AttachmentErrorCode.INVALID_NAME);
    }

    const inspector = createUploadInspector();
    const source = (body ?? new Blob([]).stream()).pipeThrough(
      inspector.stream,
    );
    const staged = await this.stage(source, contentLength);

    try {
      if (staged.size !== contentLength) {
        throw new DocumentAttachmentError("bad-length");
      }

      const inspection = inspector.finish();

      return await this.insert({
        documentId,
        staged,
        userId,
        values: { ...inspection, name },
      });
    } catch (error) {
      await staged.discard();

      throw error;
    }
  }

  // A new file and a new row in the target document, from an attachment the
  // caller can read (ADR-0022, decision 4). The file is copied, not shared.
  public async copy({
    documentId,
    sourceAttachmentId,
    userId,
  }: Actor & { sourceAttachmentId: string }): Promise<AttachmentDto> {
    await this.repository.withAccess({ documentId, userId }, async (access) => {
      requireWriter(access);
    });
    this.takeWriteToken(userId);

    // "Cannot see" and "no such attachment" are one answer.
    const sourceDocumentId =
      await this.repository.findDocumentId(sourceAttachmentId);

    if (sourceDocumentId === null) {
      throw new DocumentAttachmentError("not-found");
    }

    const source = await this.find({
      attachmentId: sourceAttachmentId,
      documentId: sourceDocumentId,
      userId,
    });
    const stream = await this.read(source);
    const staged = await this.stage(stream, source.sizeBytes);

    try {
      if (staged.size !== source.sizeBytes) {
        throw new DocumentAttachmentError(
          AttachmentErrorCode.STORAGE_UNAVAILABLE,
        );
      }

      return await this.insert({
        documentId,
        staged,
        userId,
        values: {
          contentType: source.contentType,
          height: source.height,
          kind: source.kind,
          name: source.name,
          width: source.width,
        },
      });
    } catch (error) {
      await staged.discard();

      throw error;
    }
  }

  // Only the document's owner removes a file (ADR-0022, decision 9).
  public async delete({
    attachmentId,
    documentId,
    userId,
  }: Actor & { attachmentId: string }): Promise<void> {
    const row = await this.repository.withAccess(
      { documentId, userId },
      async (access, repository) => {
        if (access.access !== DocumentAccess.OWNER) {
          throw new DocumentAttachmentError("forbidden");
        }

        this.takeWriteToken(userId);

        const found = await repository.find({ attachmentId, documentId });

        if (found === null) throw new DocumentAttachmentError("not-found");

        await repository.delete(attachmentId);

        return found;
      },
    );

    // After the commit; what fails here is the sweeper's to collect.
    try {
      await this.storage.delete(row.storageKey);
    } catch (error) {
      console.error("attachment file not deleted", toSafeLogEntry(error));
    }
  }

  private async stage(
    source: ReadableStream<Uint8Array>,
    maxBytes: number,
  ): Promise<IStagedAttachment> {
    try {
      return await this.storage.write(crypto.randomUUID(), source, {
        maxBytes,
      });
    } catch (error) {
      if (error instanceof AttachmentStorageError) {
        throw new DocumentAttachmentError(
          error.kind === "too-large"
            ? "bad-length"
            : AttachmentErrorCode.STORAGE_UNAVAILABLE,
        );
      }

      // A domain refusal raised by the inspector passes as it is; anything
      // else came from the request's body ending badly.
      if (error instanceof DocumentAttachmentError) throw error;

      throw new DocumentAttachmentError("bad-length");
    }
  }

  // Limits under the document's lock and then the owner's, after the body is
  // on the disk (ADR-0022, decision 8); the rename happens before the commit.
  private async insert({
    documentId,
    staged,
    userId,
    values,
  }: Actor & {
    staged: IStagedAttachment;
    values: Pick<
      AttachmentRow,
      "contentType" | "height" | "kind" | "name" | "width"
    >;
  }): Promise<AttachmentDto> {
    const row = await this.repository.withAccess(
      { documentId, userId },
      async (access, repository) => {
        requireWriter(access);
        await repository.lockDocument(documentId);
        await repository.lockOwner(access.ownerId);

        const ofDocument = await repository.totalOfDocument(documentId);

        if (
          ofDocument.count + 1 > AttachmentLimit.PER_DOCUMENT_COUNT ||
          ofDocument.bytes + staged.size > AttachmentLimit.PER_DOCUMENT_BYTES
        ) {
          throw new DocumentAttachmentError(AttachmentErrorCode.DOCUMENT_LIMIT);
        }

        if (
          (await repository.totalOfOwner(access.ownerId)) + staged.size >
          AttachmentLimit.PER_OWNER_BYTES
        ) {
          throw new DocumentAttachmentError(AttachmentErrorCode.OWNER_QUOTA);
        }

        const inserted = await repository.insert({
          ...values,
          documentId,
          sha256: staged.sha256,
          sizeBytes: staged.size,
          storageKey: staged.key,
          uploaderId: userId,
        });

        try {
          await staged.commit();
        } catch {
          throw new DocumentAttachmentError(
            AttachmentErrorCode.STORAGE_UNAVAILABLE,
          );
        }

        return inserted;
      },
    );

    return DocumentAttachmentEntity.initialize(row).toObject();
  }

  // 30 writes a minute per user, in this process (ADR-0022, decision 8).
  private takeWriteToken(userId: string): void {
    const now = this.now();

    if (now - this.sweptAt >= BUCKET_IDLE_MS) {
      for (const [id, { usedAt }] of this.buckets) {
        if (now - usedAt >= BUCKET_IDLE_MS) this.buckets.delete(id);
      }

      this.sweptAt = now;
    }

    const entry = this.buckets.get(userId) ?? {
      bucket: new TokenBucket({
        capacity: AttachmentLimit.WRITES_PER_MINUTE,
        now: this.now,
        rate: AttachmentLimit.WRITES_PER_MINUTE / 60,
      }),
      usedAt: now,
    };

    entry.usedAt = now;
    this.buckets.set(userId, entry);

    if (!entry.bucket.take(1)) {
      throw new DocumentAttachmentError("rate-limited", RETRY_AFTER_SECONDS);
    }
  }
}

export { DocumentAttachmentService };
