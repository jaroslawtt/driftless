import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { LocalDiskAttachmentStorage } from "./attachment-storage";
import { AttachmentStorageError } from "./attachment-storage-error.exception";

let directory = "";

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "driftless-storage-"));
});

afterEach(async () => {
  await rm(directory, { force: true, recursive: true });
});

const streamOf = (...parts: string[]): ReadableStream<Uint8Array> =>
  new ReadableStream({
    start: (controller) => {
      for (const part of parts) controller.enqueue(Buffer.from(part));

      controller.close();
    },
  });

const temporaryFiles = async (): Promise<string[]> =>
  await readdir(join(directory, "tmp")).catch(() => []);

describe("LocalDiskAttachmentStorage", () => {
  test("writes through a temporary file and renames on commit", async () => {
    const storage = new LocalDiskAttachmentStorage({ directory });
    const key = crypto.randomUUID();
    const staged = await storage.write(key, streamOf("hello ", "world"), {
      maxBytes: 100,
    });

    expect(staged.size).toBe(11);
    expect(staged.sha256).toBe(
      "b94d27b9934d3e08a52e52d7da7dabfac484efe37a5380ee9088f7ace2efcde9",
    );
    expect(await storage.exists(key)).toBe(false);
    expect(await temporaryFiles()).toHaveLength(1);

    await staged.commit();

    expect(await storage.exists(key)).toBe(true);
    expect(await temporaryFiles()).toHaveLength(0);
    expect(await new Response(await storage.read(key)).text()).toBe(
      "hello world",
    );
    expect(
      await Bun.file(
        join(directory, key.slice(0, 2), key.slice(2, 4), key),
      ).exists(),
    ).toBe(true);

    const listed: string[] = [];

    for await (const item of storage.list()) listed.push(item.key);

    expect(listed).toEqual([key]);

    await storage.delete(key);
    await storage.delete(key);

    expect(await storage.exists(key)).toBe(false);
  });

  test("discard removes the temporary file", async () => {
    const storage = new LocalDiskAttachmentStorage({ directory });
    const staged = await storage.write(crypto.randomUUID(), streamOf("x"), {
      maxBytes: 10,
    });

    await staged.discard();

    expect(await temporaryFiles()).toHaveLength(0);
  });

  test("a stream past the limit is cut off and leaves nothing", async () => {
    const storage = new LocalDiskAttachmentStorage({ directory });

    await expect(
      storage.write(crypto.randomUUID(), streamOf("12345", "67890"), {
        maxBytes: 8,
      }),
    ).rejects.toMatchObject({ kind: "too-large" });
    expect(await temporaryFiles()).toHaveLength(0);
  });

  test("an error of the source goes up as it is and leaves nothing", async () => {
    const storage = new LocalDiskAttachmentStorage({ directory });
    const failing = new ReadableStream<Uint8Array>({
      pull: () => {
        throw new Error("source failed");
      },
    });

    await expect(
      storage.write(crypto.randomUUID(), failing, { maxBytes: 8 }),
    ).rejects.toThrow("source failed");
    expect(await temporaryFiles()).toHaveLength(0);
  });

  test("a key that is not a UUID never reaches the disk", async () => {
    const storage = new LocalDiskAttachmentStorage({ directory });

    for (const key of [
      "../../etc/passwd",
      "a/b",
      "",
      "00000000-0000-0000-0000-00000000000G",
      `${crypto.randomUUID()}/..`,
      crypto.randomUUID().toUpperCase(),
    ]) {
      await expect(storage.read(key)).rejects.toBeInstanceOf(
        AttachmentStorageError,
      );
      await expect(storage.exists(key)).rejects.toMatchObject({
        kind: "invalid-key",
      });
      await expect(storage.delete(key)).rejects.toMatchObject({
        kind: "invalid-key",
      });
      await expect(
        storage.write(key, streamOf("x"), { maxBytes: 5 }),
      ).rejects.toMatchObject({ kind: "invalid-key" });
    }

    expect(await readdir(directory)).toHaveLength(0);
  });

  test("reading a missing key is not-found", async () => {
    const storage = new LocalDiskAttachmentStorage({ directory });

    await expect(storage.read(crypto.randomUUID())).rejects.toMatchObject({
      kind: "not-found",
    });
  });

  test("listing a directory with no files, or none at all, is empty", async () => {
    const storage = new LocalDiskAttachmentStorage({ directory });
    const missing = new LocalDiskAttachmentStorage({
      directory: join(directory, "never-created"),
    });

    for (const subject of [storage, missing]) {
      const listed = [];

      for await (const info of subject.list()) listed.push(info);
      for await (const info of subject.listTemporary()) listed.push(info);

      expect(listed).toHaveLength(0);
    }
  });
});
