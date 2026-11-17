// IDBKeyRange и прочие глобали IndexedDB; база — новая IDBFactory на тест.
import "fake-indexeddb/auto";
import { getDocumentSchemaVersion } from "@shared/index";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  OfflineDatabase,
  OfflineSnapshotRule,
} from "./libs/constants/constants";
import { type OfflineSnapshotInput } from "./libs/types/types";
import {
  checkOfflineSession,
  eraseOfflineSession,
  listOfflineSnapshots,
  readOfflineAvailable,
  readOfflineSessionUser,
  readOfflineSnapshot,
  recordSessionMarker,
  removeOfflineSnapshot,
  removeOfflineSnapshotsOfUser,
  saveOfflineSnapshot,
  writeOfflineAvailable,
} from "./offline-snapshots";
import { getBudget } from "./offline-snapshots.package";

const USER = "user-a";
const NOW = Date.UTC(2026, 10, 17, 12);
const HOUR = 3_600_000;
const COOKIE = (expiresAt: number): string =>
  `a=b; session-expires=${expiresAt}; c=d`;

const makeInput = (
  documentId: string,
  overrides: Partial<OfflineSnapshotInput> = {},
): OfflineSnapshotInput => ({
  userId: USER,
  documentId,
  state: new Uint8Array(100).fill(7),
  title: `Title ${documentId}`,
  excerpt: "excerpt",
  owner: { email: "ada@example.com", fullName: "Ada" },
  access: "owner",
  createdAt: "2026-11-01T10:00:00.000Z",
  updatedAt: "2026-11-02T10:00:00.000Z",
  archivedAt: null,
  trashedAt: null,
  space: { id: "s1", name: "Space", folder: null },
  generation: "0b8f2c1e-5d4a-4f3b-9c2d-1e0f9a8b7c6d",
  knownClientIds: [1, 2],
  schemaVersion: getDocumentSchemaVersion(),
  isOpening: true,
  ...overrides,
});

const noProtected = (): Promise<ReadonlySet<string>> =>
  Promise.resolve(new Set<string>());

// No marker is recorded in most tests: the session check answers `missing`,
// which erases nothing and lets the read through.
const NO_COOKIE = { now: NOW, cookieHeader: "" };

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("saveOfflineSnapshot and readOfflineSnapshot", () => {
  it("keeps the whole snapshot of a document", async () => {
    expect(await saveOfflineSnapshot(makeInput("d1"), { now: NOW })).toBe(
      "written",
    );

    const read = await readOfflineSnapshot(USER, "d1", NO_COOKIE);

    expect(read.status).toBe("found");

    if (read.status === "found") {
      // Another realm's Uint8Array (jsdom): compared as numbers.
      expect([...read.snapshot.state]).toEqual(new Array(100).fill(7));
      expect(read.snapshot.head).toMatchObject({
        title: "Title d1",
        owner: { email: "ada@example.com", fullName: "Ada" },
        space: { id: "s1" },
        generation: "0b8f2c1e-5d4a-4f3b-9c2d-1e0f9a8b7c6d",
        knownClientIds: [1, 2],
        bytes: 100,
        lastOpenedAt: NOW,
        savedAt: NOW,
      });
    }
  });

  it("a write that is not an opening keeps the last opened time", async () => {
    await saveOfflineSnapshot(makeInput("d1"), { now: NOW });
    await saveOfflineSnapshot(makeInput("d1", { isOpening: false }), {
      now: NOW + 5000,
    });

    const list = await listOfflineSnapshots(USER, NO_COOKIE);

    expect(list?.[0]?.head).toMatchObject({
      lastOpenedAt: NOW,
      savedAt: NOW + 5000,
    });
  });

  it("does not read another user's snapshot", async () => {
    await saveOfflineSnapshot(makeInput("d1"), { now: NOW });

    expect(await readOfflineSnapshot("user-b", "d1", NO_COOKIE)).toEqual({
      status: "none",
    });
    expect(await listOfflineSnapshots("user-b", NO_COOKIE)).toEqual([]);
  });

  it("another schema version is listed as outdated and never opened", async () => {
    await saveOfflineSnapshot(makeInput("d1", { schemaVersion: "old" }), {
      now: NOW,
    });

    const list = await listOfflineSnapshots(USER, NO_COOKIE);

    expect(list?.[0]?.isOutdated).toBe(true);

    const read = await readOfflineSnapshot(USER, "d1", NO_COOKIE);

    expect(read.status).toBe("outdated");
    expect("snapshot" in read).toBe(false);
  });

  it("a broken record is no snapshot", async () => {
    await saveOfflineSnapshot(makeInput("d1"), { now: NOW });

    const database = await new Promise<IDBDatabase>((resolve) => {
      const request = indexedDB.open(OfflineDatabase.NAME);

      request.onsuccess = (): void => {
        resolve(request.result);
      };
    });
    const transaction = database.transaction(
      [OfflineDatabase.HEADS_STORE],
      "readwrite",
    );

    transaction.objectStore(OfflineDatabase.HEADS_STORE).put({
      userId: USER,
      documentId: "d1",
      bytes: "many",
    });
    await new Promise<void>((resolve) => {
      transaction.oncomplete = (): void => {
        resolve();
      };
    });
    database.close();

    expect(await readOfflineSnapshot(USER, "d1", NO_COOKIE)).toEqual({
      status: "none",
    });
    expect(await listOfflineSnapshots(USER, NO_COOKIE)).toEqual([]);
  });

  it("lists the documents newest edit first", async () => {
    await saveOfflineSnapshot(makeInput("d1"), { now: NOW });
    await saveOfflineSnapshot(
      makeInput("d2", { updatedAt: "2026-11-05T10:00:00.000Z" }),
      { now: NOW },
    );

    const list = await listOfflineSnapshots(USER, NO_COOKIE);

    expect(list?.map(({ head }) => head.documentId)).toEqual(["d2", "d1"]);
  });
});

describe("getBudget", () => {
  const stubEstimate = (estimate: () => Promise<unknown>): void => {
    vi.stubGlobal("navigator", { storage: { estimate } });
  };

  it("is the user's own bytes plus half of the free quota", async () => {
    stubEstimate(() => Promise.resolve({ quota: 10_000, usage: 4000 }));

    expect(await getBudget(500)).toBe(500 + 3000);
  });

  it("is capped at 200 MiB", async () => {
    stubEstimate(() => Promise.resolve({ quota: 10 ** 12, usage: 0 }));

    expect(await getBudget(1000)).toBe(OfflineSnapshotRule.MAX_BYTES);
  });

  it("counts a full quota as no free room, never a negative one", async () => {
    stubEstimate(() => Promise.resolve({ quota: 1000, usage: 5000 }));

    expect(await getBudget(700)).toBe(700);
  });

  it("is the cap without an estimate or when it fails", async () => {
    vi.stubGlobal("navigator", { storage: {} });

    expect(await getBudget(10)).toBe(OfflineSnapshotRule.MAX_BYTES);

    stubEstimate(() => Promise.reject(new Error("no")));

    expect(await getBudget(10)).toBe(OfflineSnapshotRule.MAX_BYTES);
  });
});

describe("the budget", () => {
  // The budget is what the user holds plus half of the free quota.
  const stubQuota = (quota: number, usage: number): void => {
    vi.stubGlobal("navigator", {
      storage: { estimate: () => Promise.resolve({ quota, usage }) },
    });
  };
  // Plenty of room while the snapshots are seeded, then 200 bytes free.
  const seed = async (
    sizes: Record<string, number>,
    start = NOW,
  ): Promise<void> => {
    stubQuota(1_000_000, 0);

    let index = 0;

    for (const [id, size] of Object.entries(sizes)) {
      await saveOfflineSnapshot(
        makeInput(id, { state: new Uint8Array(size) }),
        { now: start + index },
      );
      index += 1;
    }

    stubQuota(1400, 1000);
  };

  const ids = async (): Promise<string[]> => {
    const list = await listOfflineSnapshots(USER, NO_COOKIE);

    return (list ?? []).map(({ head }) => head.documentId).sort();
  };

  it("evicts the least recently opened snapshot that does not fit", async () => {
    await seed({ old: 400, newer: 400 });

    const result = await saveOfflineSnapshot(
      makeInput("newest", { state: new Uint8Array(400) }),
      { now: NOW + 2, getProtectedIds: noProtected },
    );

    expect(result).toBe("written");
    expect(await ids()).toEqual(["newer", "newest"]);
  });

  it("never evicts a document with unsent changes, and writes nothing if it cannot fit", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    await seed({ a: 400, b: 400 });

    const result = await saveOfflineSnapshot(
      makeInput("c", { state: new Uint8Array(400) }),
      {
        now: NOW + 2,
        getProtectedIds: () => Promise.resolve(new Set(["a", "b"])),
      },
    );

    expect(result).toBe("no-room");
    expect(warn).toHaveBeenCalledTimes(1);
    expect(await ids()).toEqual(["a", "b"]);
  });

  it("rolls back the evictions of a write that still does not fit", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await seed({ a: 300, b: 300 });

    const result = await saveOfflineSnapshot(
      makeInput("huge", { state: new Uint8Array(5000) }),
      { now: NOW + 2, getProtectedIds: noProtected },
    );

    expect(result).toBe("no-room");
    expect(await ids()).toEqual(["a", "b"]);
  });
});

describe("the switch", () => {
  it("is on by default; off erases the user's snapshots and stops writes", async () => {
    expect(await readOfflineAvailable(USER)).toBe(true);
    await saveOfflineSnapshot(makeInput("d1"), { now: NOW });
    await saveOfflineSnapshot(makeInput("d2", { userId: "user-b" }), {
      now: NOW,
    });

    expect(await writeOfflineAvailable(USER, false)).toBe(true);
    expect(await readOfflineAvailable(USER)).toBe(false);
    expect(await listOfflineSnapshots(USER, NO_COOKIE)).toEqual([]);
    expect((await listOfflineSnapshots("user-b", NO_COOKIE))?.length).toBe(1);
    expect(await saveOfflineSnapshot(makeInput("d1"), { now: NOW })).toBe(
      "disabled",
    );

    await writeOfflineAvailable(USER, true);

    expect(await saveOfflineSnapshot(makeInput("d1"), { now: NOW })).toBe(
      "written",
    );
  });
});

describe("deleting", () => {
  it("removes one snapshot, or all of a user's", async () => {
    await saveOfflineSnapshot(makeInput("d1"), { now: NOW });
    await saveOfflineSnapshot(makeInput("d2"), { now: NOW });

    expect(await removeOfflineSnapshot(USER, "d1")).toBe(true);
    expect((await listOfflineSnapshots(USER, NO_COOKIE))?.length).toBe(1);

    await removeOfflineSnapshotsOfUser(USER);

    expect(await listOfflineSnapshots(USER, NO_COOKIE)).toEqual([]);
  });
});

describe("the session marker", () => {
  it("is missing until recorded, and nothing is erased then", async () => {
    await saveOfflineSnapshot(makeInput("d1"), { now: NOW });

    expect(await checkOfflineSession(NO_COOKIE)).toBe("missing");
    expect((await listOfflineSnapshots(USER, NO_COOKIE))?.length).toBe(1);
  });

  it("is valid before the end, with the clock allowed a small step back", async () => {
    const cookieHeader = COOKIE(NOW + HOUR);

    expect(await recordSessionMarker(USER, { now: NOW, cookieHeader })).toBe(
      true,
    );
    expect(await checkOfflineSession({ now: NOW + 60_000, cookieHeader })).toBe(
      "valid",
    );
    expect(
      await checkOfflineSession({
        now: NOW + 60_000 - 4 * 60_000,
        cookieHeader,
      }),
    ).toBe("valid");
  });

  it("does not record without the cookie", async () => {
    expect(
      await recordSessionMarker(USER, { now: NOW, cookieHeader: "" }),
    ).toBe(false);
  });

  it("after the end erases the snapshots and the marker", async () => {
    const cookieHeader = COOKIE(NOW + HOUR);

    await saveOfflineSnapshot(makeInput("d1"), { now: NOW });
    await recordSessionMarker(USER, { now: NOW, cookieHeader });

    expect(
      await checkOfflineSession({ now: NOW + HOUR + 1, cookieHeader }),
    ).toBe("expired");
    expect(await listOfflineSnapshots(USER, NO_COOKIE)).toEqual([]);
    expect(
      await checkOfflineSession({ now: NOW + HOUR + 2, cookieHeader }),
    ).toBe("missing");
  });

  it("a reading after the end answers nothing", async () => {
    const cookieHeader = COOKIE(NOW + HOUR);

    await saveOfflineSnapshot(makeInput("d1"), { now: NOW });
    await recordSessionMarker(USER, { now: NOW, cookieHeader });

    expect(
      await readOfflineSnapshot(USER, "d1", {
        now: NOW + 2 * HOUR,
        cookieHeader,
      }),
    ).toEqual({ status: "none" });
    expect(await readOfflineSnapshot(USER, "d1", NO_COOKIE)).toEqual({
      status: "none",
    });
  });

  it("a cookie that is gone while the marker stays is an ended session", async () => {
    await saveOfflineSnapshot(makeInput("d1"), { now: NOW });
    await recordSessionMarker(USER, {
      now: NOW,
      cookieHeader: COOKIE(NOW + HOUR),
    });

    expect(await checkOfflineSession({ now: NOW + 1, cookieHeader: "" })).toBe(
      "expired",
    );
  });

  it("the earlier of the cookie's and the copy's end counts", async () => {
    await recordSessionMarker(USER, {
      now: NOW,
      cookieHeader: COOKIE(NOW + HOUR),
    });

    expect(
      await checkOfflineSession({
        now: NOW + 30 * 60_000,
        cookieHeader: COOKIE(NOW + 10 * 60_000),
      }),
    ).toBe("expired");
  });

  it("a clock stepped back more than 5 minutes is an ended session", async () => {
    const cookieHeader = COOKIE(NOW + HOUR);

    await recordSessionMarker(USER, { now: NOW, cookieHeader });
    await checkOfflineSession({ now: NOW + 20 * 60_000, cookieHeader });

    expect(
      await checkOfflineSession({ now: NOW + 10 * 60_000, cookieHeader }),
    ).toBe("expired");
  });
});

describe("without IndexedDB", () => {
  it("answers without throwing", async () => {
    vi.stubGlobal("indexedDB", undefined);

    expect(await saveOfflineSnapshot(makeInput("d1"))).toBe("failed");
    expect(await readOfflineSnapshot(USER, "d1", NO_COOKIE)).toEqual({
      status: "unavailable",
    });
  });
});

describe("readOfflineSessionUser", () => {
  it("names the user of a valid session, and only then", async () => {
    expect(await readOfflineSessionUser(NO_COOKIE)).toEqual({
      status: "missing",
    });

    await recordSessionMarker(USER, {
      now: NOW,
      cookieHeader: COOKIE(NOW + HOUR),
    });

    expect(
      await readOfflineSessionUser({
        now: NOW,
        cookieHeader: COOKIE(NOW + HOUR),
      }),
    ).toEqual({ status: "valid", userId: USER });
    expect(
      await readOfflineSessionUser({ now: NOW + 2 * HOUR, cookieHeader: "" }),
    ).toEqual({ status: "expired" });
  });
});

describe("Sign out and another user's marker (ticket offline-first/07)", () => {
  const OTHER = "user-b";
  const cookieHeader = COOKIE(NOW + HOUR);
  const READ = { now: NOW + 2, cookieHeader };

  it("Sign out erases the user's snapshots, the marker and the user's switch", async () => {
    await saveOfflineSnapshot(makeInput("d1"), { now: NOW });
    await saveOfflineSnapshot(makeInput("d2", { userId: OTHER }), { now: NOW });
    await recordSessionMarker(USER, { now: NOW, cookieHeader });
    await writeOfflineAvailable(USER, false);

    expect(await eraseOfflineSession(USER)).toBe(true);
    expect(await listOfflineSnapshots(USER, READ)).toEqual([]);
    // The switch is back to its default (on): nothing of the user is kept.
    expect(await readOfflineAvailable(USER)).toBe(true);
    expect(await readOfflineSessionUser({ now: NOW, cookieHeader })).toEqual({
      status: "missing",
    });
    // Another user's snapshots stay.
    expect(await listOfflineSnapshots(OTHER, READ)).toHaveLength(1);
  });

  it("recording another user's marker erases the earlier user's snapshots", async () => {
    await saveOfflineSnapshot(makeInput("d1"), { now: NOW });
    await recordSessionMarker(USER, { now: NOW, cookieHeader });
    await recordSessionMarker(OTHER, { now: NOW + 1, cookieHeader });

    expect(await listOfflineSnapshots(USER, READ)).toEqual([]);
  });

  it("recording the same user's marker again keeps the snapshots", async () => {
    await saveOfflineSnapshot(makeInput("d1"), { now: NOW });
    await recordSessionMarker(USER, { now: NOW, cookieHeader });
    await recordSessionMarker(USER, { now: NOW + 1, cookieHeader });

    expect(await listOfflineSnapshots(USER, READ)).toHaveLength(1);
  });
});
