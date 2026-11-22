import { mkdir, mkdtemp, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  spyOn,
  test,
} from "bun:test";
import { eq, inArray, lt } from "drizzle-orm";
import postgres from "postgres";
import { documentAttachmentModel } from "./document-attachment.model";
import { DocumentAttachmentRepository } from "./document-attachment.repository";
import { attachmentStorage } from "./document-attachments";
import { AttachmentSweepRule } from "./libs/constants/constants";
import {
  AttachmentSweeper,
  startAttachmentSweeper,
} from "./libs/packages/attachment-sweeper/attachment-sweeper";
import { LocalDiskAttachmentStorage } from "~/libs/packages/attachment-storage/attachment-storage";
import { config } from "~/libs/packages/config/config";
import { database } from "~/libs/packages/database/database";
import { serverApp } from "~/libs/packages/server-application/server-application";
import { documentPublicationModel } from "~/packages/document-publications/document-publication.model";
import { documentVersionModel } from "~/packages/document-versions/document-version.model";
import { documentModel } from "~/packages/documents/document.model";
import { DocumentRepository } from "~/packages/documents/document.repository";
import { DocumentTrashPurger } from "~/packages/documents/libs/packages/trash-purger/trash-purger";
import { userModel } from "~/packages/users/user.model";

const DAY = 86_400_000;

// A run sweeps every row of driftless_test older than seven days, not only
// this test's, a purge deletes every document over 30 days in Trash, and that
// database is shared by every worktree. Each test therefore runs under a
// session-level advisory lock on its own connection (key 5005004; a test that
// purges from Trash takes 5005002, the Trash purger tests' key, as well, always
// after 5005004) and deletes its users before letting go. The swept files are
// in a directory of the test's own, so a sweep never touches another run's
// files. Rows an earlier killed run left behind are deleted once the lock is
// held.
const SWEEPER_TESTS_LOCK_KEY = 5_005_004;
const TRASH_PURGE_TESTS_LOCK_KEY = 5_005_002;
const lockConnection = postgres(config.database.url, {
  max: 1,
  onnotice: () => {},
});
const trashLockConnection = postgres(config.database.url, {
  max: 1,
  onnotice: () => {},
});

const userIds: string[] = [];
const directories: string[] = [];
let isTrashLocked = false;

type Stored = { id: string; key: string };

const newStorage = async (): Promise<{
  directory: string;
  storage: LocalDiskAttachmentStorage;
}> => {
  const directory = await mkdtemp(join(tmpdir(), "driftless-sweeper-"));

  directories.push(directory);

  return { directory, storage: new LocalDiskAttachmentStorage({ directory }) };
};

beforeEach(async () => {
  await lockConnection`SELECT pg_advisory_lock(${SWEEPER_TESTS_LOCK_KEY})`;
  await database.client
    .delete(documentAttachmentModel)
    .where(
      lt(documentAttachmentModel.createdAt, new Date(Date.now() - 7 * DAY)),
    );
});

afterEach(async () => {
  try {
    if (userIds.length > 0) {
      await database.client
        .delete(userModel)
        .where(inArray(userModel.id, userIds.splice(0)));
    }

    for (const directory of directories.splice(0)) {
      await rm(directory, { force: true, recursive: true });
    }
  } finally {
    try {
      if (isTrashLocked) {
        isTrashLocked = false;
        await trashLockConnection`SELECT pg_advisory_unlock(${TRASH_PURGE_TESTS_LOCK_KEY})`;
      }
    } finally {
      await lockConnection`SELECT pg_advisory_unlock(${SWEEPER_TESTS_LOCK_KEY})`;
    }
  }
});

afterAll(async () => {
  await lockConnection.end();
  await trashLockConnection.end();
});

const lockTrashPurges = async (): Promise<void> => {
  await trashLockConnection`SELECT pg_advisory_lock(${TRASH_PURGE_TESTS_LOCK_KEY})`;
  isTrashLocked = true;
  await database.client
    .delete(documentModel)
    .where(lt(documentModel.trashedAt, new Date(Date.now() - 30 * DAY)));
};

const contentOf = (...attachmentIds: string[]): Record<string, unknown> => {
  return {
    type: "doc",
    content: [
      { type: "paragraph" },
      ...attachmentIds.map((attachmentId) => ({
        type: "image",
        attrs: { attachmentId, alt: "" },
      })),
    ],
  };
};

type Actor = { id: string; token: string };

const signUp = async (): Promise<Actor> => {
  const response = await serverApp.app.request("/auth/sign-up", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      fullName: "Sweeper Tester",
      email: `sweeper-${crypto.randomUUID()}@example.com`,
      password: "lovelace1",
      hasAcceptedTerms: true,
    }),
  });
  const body = (await response.json()) as {
    user: { id: string };
    session: { token: string };
  };

  userIds.push(body.user.id);

  return { id: body.user.id, token: body.session.token };
};

const makeDocument = async (
  ownerId: string,
  content: Record<string, unknown> = contentOf(),
): Promise<string> => {
  const [row] = await database.client
    .insert(documentModel)
    .values({ ownerId, title: "Sweeper", content: content as never })
    .returning({ id: documentModel.id });

  if (row === undefined) throw new Error("document was not inserted");

  return row.id;
};

const bytes = (text: string): ReadableStream<Uint8Array> => {
  return new Response(text).body ?? new ReadableStream();
};

const pathOf = (directory: string, key: string): string => {
  return join(directory, key.slice(0, 2), key.slice(2, 4), key);
};

const putFile = async (
  {
    directory,
    storage,
  }: { directory: string; storage: LocalDiskAttachmentStorage },
  key: string,
  ageDays: number,
): Promise<void> => {
  const staged = await storage.write(key, bytes("data"), { maxBytes: 100 });
  const when = new Date(Date.now() - ageDays * DAY);

  await staged.commit();
  await utimes(pathOf(directory, key), when, when);
};

// A row and its file, `ageDays` old.
const makeAttachment = async ({
  ageDays,
  documentId,
  id = crypto.randomUUID(),
  place,
}: {
  ageDays: number;
  documentId: string;
  id?: string;
  place: { directory: string; storage: LocalDiskAttachmentStorage };
}): Promise<Stored> => {
  const key = crypto.randomUUID();

  await putFile(place, key, ageDays);
  await database.client.insert(documentAttachmentModel).values({
    id,
    documentId,
    name: "file.bin",
    contentType: "application/octet-stream",
    kind: "file",
    sizeBytes: 4,
    sha256: "0".repeat(64),
    storageKey: key,
    createdAt: new Date(Date.now() - ageDays * DAY),
  });

  return { id, key };
};

const rowExists = async (id: string): Promise<boolean> => {
  const rows = await database.client
    .select({ id: documentAttachmentModel.id })
    .from(documentAttachmentModel)
    .where(eq(documentAttachmentModel.id, id));

  return rows.length > 0;
};

type SweeperOptions = ConstructorParameters<typeof AttachmentSweeper>[0];

const sweeperOver = (
  storage: SweeperOptions["storage"],
  overrides: Partial<SweeperOptions> = {},
): AttachmentSweeper => {
  return new AttachmentSweeper({
    batchSize: AttachmentSweepRule.BATCH_SIZE,
    interval: AttachmentSweepRule.INTERVAL,
    orphanAfter: AttachmentSweepRule.ORPHAN_AFTER,
    repository: new DocumentAttachmentRepository(database.client),
    storage,
    unreferencedAfter: AttachmentSweepRule.UNREFERENCED_AFTER,
    ...overrides,
  });
};

describe("pass 1: attachments nothing refers to", () => {
  test("an old one with no reference goes, row and file; a younger one, one in the document and one in a stored version stay", async () => {
    const place = await newStorage();
    const { id: ownerId } = await signUp();
    const referenced = crypto.randomUUID();
    const inVersion = crypto.randomUUID();
    const documentId = await makeDocument(ownerId, contentOf(referenced));
    const lost = await makeAttachment({ ageDays: 8, documentId, place });
    const young = await makeAttachment({ ageDays: 6, documentId, place });
    const kept = await makeAttachment({
      ageDays: 30,
      documentId,
      id: referenced,
      place,
    });
    const held = await makeAttachment({
      ageDays: 30,
      documentId,
      id: inVersion,
      place,
    });
    const [document] = await database.client
      .select({ generation: documentModel.generation })
      .from(documentModel)
      .where(eq(documentModel.id, documentId));

    await database.client.insert(documentVersionModel).values({
      documentId,
      historySequence: 1,
      schemaVersion: "test",
      contentHash: "0".repeat(64),
      contentBytes: 10,
      content: contentOf(inVersion) as never,
      kind: "automatic",
      sourceGeneration: document?.generation ?? crypto.randomUUID(),
    });

    const result = await sweeperOver(place.storage).sweep();

    expect(result?.unreferenced).toBe(1);
    expect(await rowExists(lost.id)).toBe(false);
    expect(await place.storage.exists(lost.key)).toBe(false);

    for (const attachment of [young, kept, held]) {
      expect(await rowExists(attachment.id)).toBe(true);
      expect(await place.storage.exists(attachment.key)).toBe(true);
    }
  });

  test("one that only a web publication's snapshot names stays (ADR-0029, decision 4)", async () => {
    const place = await newStorage();
    const { id: ownerId } = await signUp();
    const inSnapshot = crypto.randomUUID();
    const documentId = await makeDocument(ownerId);
    const lost = await makeAttachment({ ageDays: 8, documentId, place });
    const held = await makeAttachment({
      ageDays: 30,
      documentId,
      id: inSnapshot,
      place,
    });

    await database.client.insert(documentPublicationModel).values({
      documentId,
      token: "T".repeat(43),
      title: "Sweeper",
      content: contentOf(inSnapshot) as never,
      contentHash: "0".repeat(64),
    });

    const result = await sweeperOver(place.storage).sweep();

    expect(result?.unreferenced).toBe(1);
    expect(await rowExists(lost.id)).toBe(false);
    expect(await rowExists(held.id)).toBe(true);
    expect(await place.storage.exists(held.key)).toBe(true);
  });

  test("steps over batches of documents", async () => {
    const place = await newStorage();
    const { id: ownerId } = await signUp();
    const lost: Stored[] = [];

    for (let index = 0; index < 5; index += 1) {
      const documentId = await makeDocument(ownerId);

      lost.push(await makeAttachment({ ageDays: 9, documentId, place }));
    }

    const result = await sweeperOver(place.storage, { batchSize: 2 }).sweep();

    expect(result?.unreferenced).toBe(5);

    for (const { id, key } of lost) {
      expect(await rowExists(id)).toBe(false);
      expect(await place.storage.exists(key)).toBe(false);
    }
  });

  test("an error in one document's step is logged and the others still go; a failed file delete is left to pass 2", async () => {
    const place = await newStorage();
    const { storage } = place;
    const { id: ownerId } = await signUp();
    const first = await makeDocument(ownerId);
    const second = await makeDocument(ownerId);
    const third = await makeDocument(ownerId);
    const a = await makeAttachment({ ageDays: 9, documentId: first, place });
    const b = await makeAttachment({ ageDays: 9, documentId: second, place });
    const c = await makeAttachment({ ageDays: 9, documentId: third, place });
    const repository = new DocumentAttachmentRepository(database.client);
    const failing = {
      tryWithSweepLock: repository.tryWithSweepLock.bind(repository),
      findDocumentIdsWithAttachmentsBefore:
        repository.findDocumentIdsWithAttachmentsBefore.bind(repository),
      findExistingStorageKeys:
        repository.findExistingStorageKeys.bind(repository),
      deleteUnreferencedBefore: async (
        parameters: Parameters<
          DocumentAttachmentRepository["deleteUnreferencedBefore"]
        >[0],
      ) => {
        if (parameters.documentId === first) throw new Error("boom");

        return await repository.deleteUnreferencedBefore(parameters);
      },
    };
    const flaky = {
      list: () => storage.list(),
      listTemporary: () => storage.listTemporary(),
      deleteTemporary: (key: string) => storage.deleteTemporary(key),
      delete: async (key: string) => {
        if (key === b.key) throw new Error("disk");

        await storage.delete(key);
      },
    };
    const errors = spyOn(console, "error").mockImplementation(() => {});

    try {
      await sweeperOver(flaky, { repository: failing }).sweep();
      expect(errors).toHaveBeenCalled();
    } finally {
      errors.mockRestore();
    }

    expect(await rowExists(a.id)).toBe(true);
    expect(await rowExists(b.id)).toBe(false);
    expect(await storage.exists(b.key)).toBe(true);
    expect(await rowExists(c.id)).toBe(false);
    expect(await storage.exists(c.key)).toBe(false);

    // The file with no row is pass 2's, and it is nine days old.
    await sweeperOver(storage).sweep();

    expect(await storage.exists(b.key)).toBe(false);
    expect(await rowExists(a.id)).toBe(false);
  });
});

describe("passes 2 and 3: files with no row, temporary files", () => {
  test("a file with no row goes after a day, a younger one and one with a row stay", async () => {
    const place = await newStorage();
    const { id: ownerId } = await signUp();
    const withRow = await makeAttachment({
      ageDays: 2,
      documentId: await makeDocument(ownerId),
      place,
    });
    const old = crypto.randomUUID();
    const fresh = crypto.randomUUID();

    await putFile(place, old, 2);
    await putFile(place, fresh, 0);

    const result = await sweeperOver(place.storage).sweep();

    expect(result?.orphans).toBe(1);
    expect(await place.storage.exists(old)).toBe(false);
    expect(await place.storage.exists(fresh)).toBe(true);
    // Two days old and unreferenced, but seven days are what a row needs.
    expect(await place.storage.exists(withRow.key)).toBe(true);
  });

  test("never touches an avatar in avatars/, however old (ADR-0024, decision 9)", async () => {
    const place = await newStorage();
    // The avatars' storage as the user-avatars barrel builds it, under the
    // attachments' directory.
    const avatars = {
      directory: join(place.directory, "avatars"),
      storage: new LocalDiskAttachmentStorage({
        directory: join(place.directory, "avatars"),
      }),
    };
    const avatar = crypto.randomUUID();
    const orphan = crypto.randomUUID();

    await putFile(avatars, avatar, 30);
    await mkdir(join(avatars.directory, "tmp"), { recursive: true });
    await writeFile(join(avatars.directory, "tmp", crypto.randomUUID()), "x");
    // A control: an attachment file with no row, as old, does go.
    await putFile(place, orphan, 30);

    const result = await sweeperOver(place.storage).sweep();

    expect(result?.orphans).toBe(1);
    expect(result?.temporary).toBe(0);
    expect(await place.storage.exists(orphan)).toBe(false);
    expect(await avatars.storage.exists(avatar)).toBe(true);
  });

  test("a temporary file goes after a day, a younger one stays", async () => {
    const { directory, storage } = await newStorage();
    const old = crypto.randomUUID();
    const fresh = crypto.randomUUID();

    await mkdir(join(directory, "tmp"), { recursive: true });

    for (const [name, ageDays] of [
      [old, 2],
      [fresh, 0],
    ] as const) {
      const path = join(directory, "tmp", name);
      const when = new Date(Date.now() - ageDays * DAY);

      await writeFile(path, "partial");
      await utimes(path, when, when);
    }

    // Not a key, so never touched whatever its age.
    await writeFile(join(directory, "tmp", "notes.txt"), "x");

    const result = await sweeperOver(storage).sweep();
    const left: string[] = [];

    for await (const { key } of storage.listTemporary()) left.push(key);

    expect(result?.temporary).toBe(1);
    expect(left).toEqual([fresh]);
  });
});

describe("runs", () => {
  test("a run does nothing while another holds the lock, and runs once it is let go", async () => {
    const place = await newStorage();
    const { id: ownerId } = await signUp();
    const documentId = await makeDocument(ownerId);
    const lost = await makeAttachment({ ageDays: 9, documentId, place });
    const other = postgres(config.database.url, { max: 1, onnotice: () => {} });

    try {
      await other`SELECT pg_advisory_lock(hashtextextended('attachment-sweeper', 0))`;

      expect(await sweeperOver(place.storage).sweep()).toBeNull();
      expect(await rowExists(lost.id)).toBe(true);

      await other`SELECT pg_advisory_unlock(hashtextextended('attachment-sweeper', 0))`;

      expect((await sweeperOver(place.storage).sweep())?.unreferenced).toBe(1);
    } finally {
      await other.end();
    }
  });

  test("runs never overlap, and a failed run is tried again at the next interval", async () => {
    let running = 0;
    let overlapped = false;
    let calls = 0;
    const repository = {
      deleteUnreferencedBefore: async (): Promise<string[]> => [],
      findDocumentIdsWithAttachmentsBefore: async (): Promise<string[]> => [],
      findExistingStorageKeys: async (): Promise<Set<string>> => new Set(),
      tryWithSweepLock: async <T>(): Promise<{ result: T } | null> => {
        running += 1;
        overlapped ||= running > 1;
        calls += 1;
        // Longer than the interval: the next run waits for this one's end.
        await Bun.sleep(40);
        running -= 1;

        if (calls === 1) throw new Error("database down");

        return null;
      },
    };
    const { storage } = await newStorage();
    const sweeper = sweeperOver(storage, { interval: 10, repository });
    const errors = spyOn(console, "error").mockImplementation(() => {});

    try {
      sweeper.start();
      await Bun.sleep(300);
    } finally {
      sweeper.stop();
      errors.mockRestore();
    }

    expect(overlapped).toBe(false);
    expect(calls).toBeGreaterThanOrEqual(3);
  });

  test("a reload under bun --hot takes over the previous schedule and adds no run; a stopped previous one starts nothing", async () => {
    const { storage } = await newStorage();
    const make = (): AttachmentSweeper =>
      sweeperOver(storage, { interval: 60_000 });
    const previous = make();
    const next = make();

    previous.start(5_000);
    startAttachmentSweeper({ previous, sweeper: next });

    expect(previous.getNextRunDelay()).toBeNull();
    expect(next.getNextRunDelay()).toBeGreaterThan(3_000);
    next.stop();

    const afterShutdown = make();
    const reloaded = make();

    afterShutdown.start();
    afterShutdown.stop();
    startAttachmentSweeper({ previous: afterShutdown, sweeper: reloaded });
    expect(reloaded.getNextRunDelay()).toBeNull();

    const fresh = make();

    startAttachmentSweeper({ previous: undefined, sweeper: fresh });
    expect(fresh.getNextRunDelay()).not.toBeNull();
    fresh.stop();
  });
});

describe("purge of documents", () => {
  const trashAndPurge = async (
    documentId: string,
    token: string,
  ): Promise<number> => {
    let status = 0;

    for (const action of ["trash", "purge"]) {
      const response = await serverApp.app.request(`/documents/${action}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ ids: [documentId] }),
      });

      status = response.status;
    }

    return status;
  };

  // A document of a new owner with two attachments in the run's own storage.
  const seed = async (): Promise<{
    documentId: string;
    keys: string[];
    token: string;
  }> => {
    const { id, token } = await signUp();
    const documentId = await makeDocument(id);
    const keys: string[] = [];

    for (let index = 0; index < 2; index += 1) {
      const key = crypto.randomUUID();
      const staged = await attachmentStorage.write(key, bytes("x"), {
        maxBytes: 100,
      });

      await staged.commit();
      await database.client.insert(documentAttachmentModel).values({
        documentId,
        name: "f",
        contentType: "application/octet-stream",
        kind: "file",
        sizeBytes: 1,
        sha256: "0".repeat(64),
        storageKey: key,
      });
      keys.push(key);
    }

    return { documentId, keys, token };
  };

  test("POST /documents/purge deletes the files of the document and of nobody else", async () => {
    const mine = await seed();
    const other = await seed();

    expect(await trashAndPurge(mine.documentId, mine.token)).toBe(204);

    for (const key of mine.keys) {
      expect(await attachmentStorage.exists(key)).toBe(false);
    }

    for (const key of other.keys) {
      expect(await attachmentStorage.exists(key)).toBe(true);
    }
  });

  test("a storage failure is logged and the answer stays 204; the sweeper takes the files later", async () => {
    const { documentId, keys, token } = await seed();
    const failing = spyOn(attachmentStorage, "delete").mockRejectedValue(
      new Error("disk"),
    );
    const errors = spyOn(console, "error").mockImplementation(() => {});

    try {
      expect(await trashAndPurge(documentId, token)).toBe(204);
      expect(failing).toHaveBeenCalledTimes(keys.length);
    } finally {
      failing.mockRestore();
      errors.mockRestore();
    }

    for (const key of keys) {
      expect(await attachmentStorage.exists(key)).toBe(true);
    }

    // No row names them now: pass 2 takes them once they are a day old. The
    // run's directory is shared with the other tests of the file, so only
    // these two files are made old.
    const when = new Date(Date.now() - 2 * DAY);

    for (const key of keys) {
      await utimes(pathOf(config.attachments.dir, key), when, when);
    }

    const result = await sweeperOver(attachmentStorage).sweep();

    expect(result?.orphans).toBeGreaterThanOrEqual(keys.length);

    for (const key of keys) {
      expect(await attachmentStorage.exists(key)).toBe(false);
    }
  });

  test("the hourly purge of documents 30 days in Trash deletes their files too", async () => {
    await lockTrashPurges();

    const { documentId, keys } = await seed();
    const purger = new DocumentTrashPurger({
      batchSize: 100,
      deleteAttachmentFile: async (key) => {
        await attachmentStorage.delete(key);
      },
      documentRepository: new DocumentRepository(database.client),
      interval: 3_600_000,
    });

    await database.client
      .update(documentModel)
      .set({ trashedAt: new Date(Date.now() - 31 * DAY) })
      .where(eq(documentModel.id, documentId));

    expect(await purger.purgeExpired()).toBeGreaterThanOrEqual(1);

    for (const key of keys) {
      expect(await attachmentStorage.exists(key)).toBe(false);
    }
  });
});
