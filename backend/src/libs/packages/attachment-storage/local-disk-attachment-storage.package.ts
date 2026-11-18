import {
  type FileHandle,
  mkdir,
  open,
  opendir,
  rename,
  stat,
  unlink,
} from "node:fs/promises";
import { join } from "node:path";
import { AttachmentStorageError } from "./attachment-storage-error.exception";
import {
  type IAttachmentStorage,
  type IStagedAttachment,
  type IStoredAttachmentInfo,
} from "./attachment-storage.interface";

// A server UUID and nothing else: no separator, no dot, no name.
const KEY_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const TEMPORARY_DIRECTORY = "tmp";

type Constructor = { directory: string };

// Bun's opendir reports a missing directory only when it is read, so a listing
// treats ENOENT, from any level, as "nothing there" (a fresh directory has no
// tmp/ until the first upload).
const isMissing = (error: unknown): boolean => {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "ENOENT"
  );
};

const assertKey = (key: string): void => {
  if (!KEY_PATTERN.test(key)) throw new AttachmentStorageError("invalid-key");
};

// Files on the disk of this process (ADR-0022, decision 1): `<dir>/ab/cd/<key>`,
// written through `<dir>/tmp/<uuid>`. The path is built from the key alone,
// which is checked against the UUID pattern before any disk call.
class LocalDiskAttachmentStorage implements IAttachmentStorage {
  private readonly directory: string;

  public constructor({ directory }: Constructor) {
    this.directory = directory;
  }

  public async write(
    key: string,
    stream: ReadableStream<Uint8Array>,
    { maxBytes }: { maxBytes: number },
  ): Promise<IStagedAttachment> {
    assertKey(key);

    const temporary = join(
      this.directory,
      TEMPORARY_DIRECTORY,
      crypto.randomUUID(),
    );
    const finalPath = this.pathOf(key);
    const reader = stream.getReader();
    const hasher = new Bun.CryptoHasher("sha256");
    let size = 0;
    let handle: FileHandle;

    try {
      await mkdir(join(this.directory, TEMPORARY_DIRECTORY), {
        recursive: true,
      });
      handle = await open(temporary, "wx", 0o600);
    } catch {
      await reader.cancel().catch(() => {});

      throw new AttachmentStorageError("unavailable");
    }

    const abandon = async (): Promise<void> => {
      await reader.cancel().catch(() => {});
      await handle.close().catch(() => {});
      await unlink(temporary).catch(() => {});
    };

    for (;;) {
      let chunk: Awaited<ReturnType<typeof reader.read>>;

      try {
        chunk = await reader.read();
      } catch (error) {
        // The source failed: not the disk's fault, so it goes up as it is.
        await abandon();

        throw error;
      }

      if (chunk.done) break;

      size += chunk.value.byteLength;

      if (size > maxBytes) {
        await abandon();

        throw new AttachmentStorageError("too-large");
      }

      hasher.update(chunk.value);

      try {
        await handle.write(chunk.value);
      } catch {
        await abandon();

        throw new AttachmentStorageError("unavailable");
      }
    }

    try {
      await handle.close();
    } catch {
      await abandon();

      throw new AttachmentStorageError("unavailable");
    }

    let isCommitted = false;

    return {
      key,
      sha256: hasher.digest("hex"),
      size,
      commit: async () => {
        try {
          await mkdir(join(finalPath, ".."), { recursive: true });
          await rename(temporary, finalPath);
          isCommitted = true;
        } catch {
          throw new AttachmentStorageError("unavailable");
        }
      },
      discard: async () => {
        if (!isCommitted) await unlink(temporary).catch(() => {});
      },
    };
  }

  public async read(key: string): Promise<ReadableStream<Uint8Array>> {
    assertKey(key);

    const file = Bun.file(this.pathOf(key));

    if (!(await file.exists())) throw new AttachmentStorageError("not-found");

    return file.stream();
  }

  public async delete(key: string): Promise<void> {
    assertKey(key);

    try {
      await unlink(this.pathOf(key));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return;

      throw new AttachmentStorageError("unavailable");
    }
  }

  public async exists(key: string): Promise<boolean> {
    assertKey(key);

    return await Bun.file(this.pathOf(key)).exists();
  }

  public async *list(): AsyncIterable<IStoredAttachmentInfo> {
    try {
      let first;

      try {
        first = await opendir(this.directory);
      } catch {
        return;
      }

      for await (const a of first) {
        if (!a.isDirectory() || !/^[0-9a-f]{2}$/.test(a.name)) continue;

        for await (const b of await opendir(join(this.directory, a.name))) {
          if (!b.isDirectory() || !/^[0-9a-f]{2}$/.test(b.name)) continue;

          for await (const file of await opendir(
            join(this.directory, a.name, b.name),
          )) {
            if (!file.isFile() || !KEY_PATTERN.test(file.name)) continue;

            const info = await stat(
              join(this.directory, a.name, b.name, file.name),
            );

            yield { key: file.name, modifiedAt: info.mtime, size: info.size };
          }
        }
      }
    } catch (error: unknown) {
      if (!isMissing(error)) throw error;
    }
  }

  public async *listTemporary(): AsyncIterable<IStoredAttachmentInfo> {
    try {
      let directory;

      try {
        directory = await opendir(join(this.directory, TEMPORARY_DIRECTORY));
      } catch {
        return;
      }

      for await (const file of directory) {
        if (!file.isFile() || !KEY_PATTERN.test(file.name)) continue;

        try {
          const info = await stat(
            join(this.directory, TEMPORARY_DIRECTORY, file.name),
          );

          yield { key: file.name, modifiedAt: info.mtime, size: info.size };
        } catch {
          // Renamed or discarded since the directory was read.
        }
      }
    } catch (error: unknown) {
      if (!isMissing(error)) throw error;
    }
  }

  public async deleteTemporary(key: string): Promise<void> {
    assertKey(key);

    await unlink(join(this.directory, TEMPORARY_DIRECTORY, key)).catch(
      (error: unknown) => {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return;

        throw new AttachmentStorageError("unavailable");
      },
    );
  }

  private pathOf(key: string): string {
    return join(this.directory, key.slice(0, 2), key.slice(2, 4), key);
  }
}

export { LocalDiskAttachmentStorage };
