import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import {
  appendLocalUpdates,
  createLocalCopy,
  deleteLocalCopies,
  deleteLocalCopy,
  type LocalCopyKey,
  readLocalCopies,
} from "./local-copies";

// Хранилище локальных копий (ADR-0014, решения 1, 2, 4, 8): IndexedDB в
// jsdom — fake-indexeddb, новая база на каждый тест.

const USER_ID = "user-a";
const DOCUMENT_KEY = "document:0b8f2c1e-5d4a-4f3b-9c2d-1e0f9a8b7c6d";

const getKey = (pageId: string, userId = USER_ID): LocalCopyKey => ({
  userId,
  documentKey: DOCUMENT_KEY,
  pageId,
});

const createCopy = (key: LocalCopyKey, base: Uint8Array): Promise<boolean> => {
  return createLocalCopy({
    ...key,
    base,
    knownClientIds: [7],
    schemaVersion: "v1",
  });
};

const getText = (updates: Uint8Array[]): string => {
  const doc = new Y.Doc();

  for (const update of updates) {
    Y.applyUpdate(doc, update);
  }

  return doc.getText("t").toString();
};

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("local-copies: запись и чтение", () => {
  it("base и два обновления читаются по [userId, documentKey] по порядку; другой userId их не видит", async () => {
    const doc = new Y.Doc();
    const updates: Uint8Array[] = [];

    doc.getText("t").insert(0, "a");

    const base = Y.encodeStateAsUpdate(doc);

    doc.on("update", (update: Uint8Array) => {
      updates.push(update);
    });
    doc.getText("t").insert(1, "b");
    doc.getText("t").insert(2, "c");

    expect(await createCopy(getKey("page-1"), base)).toBe(true);

    for (const update of updates) {
      expect(
        await appendLocalUpdates({
          key: getKey("page-1"),
          updates: [update],
          knownClientIds: [7, 8],
        }),
      ).toBe(true);
    }

    const [copy, ...rest] = await readLocalCopies({
      userId: USER_ID,
      documentKey: DOCUMENT_KEY,
    });

    expect(rest).toHaveLength(0);
    // Структурный клон fake-indexeddb — из другого realm, сравниваются байты.
    expect(Array.from(copy?.base ?? [])).toEqual(Array.from(base));
    expect(copy?.updates.map((update) => Array.from(update))).toEqual(
      updates.map((update) => Array.from(update)),
    );
    expect(copy?.knownClientIds).toEqual([7, 8]);
    expect(copy?.schemaVersion).toBe("v1");
    expect(getText([copy?.base ?? new Uint8Array(), ...updates])).toBe("abc");
    expect(
      await readLocalCopies({ userId: "user-b", documentKey: DOCUMENT_KEY }),
    ).toEqual([]);
  });

  it("каждая запись поднимает revision", async () => {
    await createCopy(getKey("page-1"), new Uint8Array([0, 0]));

    const [first] = await readLocalCopies({
      userId: USER_ID,
      documentKey: DOCUMENT_KEY,
    });

    await appendLocalUpdates({
      key: getKey("page-1"),
      updates: [],
      knownClientIds: [7],
    });

    const [second] = await readLocalCopies({
      userId: USER_ID,
      documentKey: DOCUMENT_KEY,
    });

    expect(second?.revision).toBeGreaterThan(first?.revision ?? 0);
  });

  it("дописывание в запись, которой нет, ничего не создаёт и отвечает false", async () => {
    expect(
      await appendLocalUpdates({
        key: getKey("page-1"),
        updates: [new Uint8Array([0, 0])],
        knownClientIds: [],
      }),
    ).toBe(false);
    expect(
      await readLocalCopies({ userId: USER_ID, documentKey: DOCUMENT_KEY }),
    ).toEqual([]);
  });

  it("больше 100 обновлений сливаются в base, текст тот же", async () => {
    const doc = new Y.Doc();
    const text = doc.getText("t");

    await createCopy(getKey("page-1"), Y.encodeStateAsUpdate(doc));

    const updates: Uint8Array[] = [];

    doc.on("update", (update: Uint8Array) => {
      updates.push(update);
    });

    for (let index = 0; index < 101; index += 1) {
      text.insert(text.length, "x");
    }

    for (const update of updates) {
      await appendLocalUpdates({
        key: getKey("page-1"),
        updates: [update],
        knownClientIds: [],
      });
    }

    const [copy] = await readLocalCopies({
      userId: USER_ID,
      documentKey: DOCUMENT_KEY,
    });

    expect(copy?.updates).toHaveLength(0);
    expect(getText([copy?.base ?? new Uint8Array()])).toBe("x".repeat(101));
  });
});

describe("local-copies: условное удаление", () => {
  it("запись, чей revision изменился после чтения, остаётся; неизменённая удаляется", async () => {
    await createCopy(getKey("page-1"), new Uint8Array([0, 0]));
    await createCopy(getKey("page-2"), new Uint8Array([0, 0]));

    const read = await readLocalCopies({
      userId: USER_ID,
      documentKey: DOCUMENT_KEY,
    });

    // Вторая вкладка пишет после чтения.
    await appendLocalUpdates({
      key: getKey("page-2"),
      updates: [],
      knownClientIds: [9],
    });

    expect(await deleteLocalCopies(read)).toBe(true);

    const left = await readLocalCopies({
      userId: USER_ID,
      documentKey: DOCUMENT_KEY,
    });

    expect(left.map(({ pageId }) => pageId)).toEqual(["page-2"]);
  });

  it("свою запись страница удаляет без условия", async () => {
    await createCopy(getKey("page-1"), new Uint8Array([0, 0]));

    expect(await deleteLocalCopy(getKey("page-1"))).toBe(true);
    expect(
      await readLocalCopies({ userId: USER_ID, documentKey: DOCUMENT_KEY }),
    ).toEqual([]);
  });
});

describe("local-copies: база не открывается", () => {
  it("indexedDB нет: функции не бросают, чтение пустое", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.stubGlobal("indexedDB", undefined);

    expect(await createCopy(getKey("page-1"), new Uint8Array([0, 0]))).toBe(
      false,
    );
    expect(
      await appendLocalUpdates({
        key: getKey("page-1"),
        updates: [],
        knownClientIds: [],
      }),
    ).toBe(false);
    expect(
      await readLocalCopies({ userId: USER_ID, documentKey: DOCUMENT_KEY }),
    ).toEqual([]);
    expect(await deleteLocalCopy(getKey("page-1"))).toBe(false);
    expect(await deleteLocalCopies([])).toBe(false);
  });

  it("open с ошибкой: функции не бросают, чтение пустое, предупреждение в console.warn", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    vi.spyOn(globalThis.indexedDB, "open").mockImplementation(() => {
      throw new DOMException("denied", "SecurityError");
    });

    expect(await createCopy(getKey("page-1"), new Uint8Array([0, 0]))).toBe(
      false,
    );
    expect(
      await readLocalCopies({ userId: USER_ID, documentKey: DOCUMENT_KEY }),
    ).toEqual([]);
    expect(warn).toHaveBeenCalled();
  });

  it("put с QuotaExceededError: запись отвечает false и не бросает", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);

    const { IDBObjectStore } = await import("fake-indexeddb");

    vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });

    expect(await createCopy(getKey("page-1"), new Uint8Array([0, 0]))).toBe(
      false,
    );
  });
});
