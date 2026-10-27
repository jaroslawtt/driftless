// IDBKeyRange и прочие глобали IndexedDB; база — новая IDBFactory на тест.
import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import {
  appendLocalUpdates,
  createLocalCopy,
  createLocalCopyWriter,
  deleteLocalCopies,
  deleteLocalCopy,
  type LocalCopyKey,
  type LocalCopyWriter,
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

    expect(await deleteLocalCopies(read)).toEqual([getKey("page-1")]);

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
    expect(await deleteLocalCopies([])).toBeNull();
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

// Сколько записей в store, без обёртки пакета.
const countRaw = (store: "copies" | "updates"): Promise<number> => {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("driftless-local-copies", 1);

    request.onsuccess = (): void => {
      const database = request.result;
      const count = database.transaction(store).objectStore(store).count();

      count.onsuccess = (): void => {
        database.close();
        resolve(count.result);
      };
    };
    request.onerror = (): void => {
      reject(request.error ?? new Error("open"));
    };
  });
};

const settle = (ms = 30): Promise<void> => {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
};

describe("local-copies: раскладка", () => {
  it("дописывание кладёт обновление отдельной записью: base не переписывается", async () => {
    const big = new Y.Doc();

    big.getText("t").insert(0, "x".repeat(200_000));
    await createCopy(getKey("page-1"), Y.encodeStateAsUpdate(big));

    const { IDBObjectStore } = await import("fake-indexeddb");
    const put = vi.spyOn(IDBObjectStore.prototype, "put");

    await appendLocalUpdates({
      key: getKey("page-1"),
      updates: [new Uint8Array([0, 0])],
      knownClientIds: [7],
    });

    // Байты записи, массивы обновлений тоже; ArrayBuffer.isView — и для
    // значений из другого realm (так их отдаёт fake-indexeddb).
    const getBytes = (field: unknown): number =>
      ArrayBuffer.isView(field)
        ? field.byteLength
        : Array.isArray(field)
          ? field.reduce<number>((sum, item) => sum + getBytes(item), 0)
          : 0;
    const written = put.mock.calls.map(([value]) =>
      Object.values(value as Record<string, unknown>).reduce<number>(
        (sum, field) => sum + getBytes(field),
        0,
      ),
    );

    expect(put).toHaveBeenCalled();
    expect(Math.max(...written)).toBeLessThan(1000);
  });

  it("условное удаление уносит и обновления записи", async () => {
    await createCopy(getKey("page-1"), new Uint8Array([0, 0]));
    await appendLocalUpdates({
      key: getKey("page-1"),
      updates: [new Uint8Array([0, 0])],
      knownClientIds: [],
    });

    expect(await countRaw("updates")).toBe(2);

    await deleteLocalCopies(
      await readLocalCopies({ userId: USER_ID, documentKey: DOCUMENT_KEY }),
    );

    expect(await countRaw("copies")).toBe(0);
    expect(await countRaw("updates")).toBe(0);
  });
});

describe("local-copies: запись страницы", () => {
  const writers: LocalCopyWriter[] = [];

  const createWriter = (
    pageId: string,
    document = new Y.Doc(),
    createDelay = 50,
  ): LocalCopyWriter => {
    const writer = createLocalCopyWriter({
      key: getKey(pageId),
      document,
      knownClientIds: new Set([7]),
      schemaVersion: "v1",
      onStateChange: () => undefined,
      createDelay,
    });

    writer.attach();
    writers.push(writer);

    return writer;
  };

  const readPages = async (): Promise<string[]> => {
    return (
      await readLocalCopies({ userId: USER_ID, documentKey: DOCUMENT_KEY })
    ).map(({ pageId }) => pageId);
  };

  afterEach(() => {
    for (const writer of writers.splice(0)) {
      writer.detach();
    }
  });

  it("запись появляется не раньше createDelay: правка, подтверждённая за это время, ничего не пишет", async () => {
    const writer = createWriter("page-1", new Y.Doc(), 200);

    writer.save(new Uint8Array([0, 0]));
    await settle(50);

    expect(await readPages()).toEqual([]);

    writer.remove();
    await settle(250);

    expect(await readPages()).toEqual([]);
  });

  it("createNow пишет сразу; create, поставленный до remove, не пишет", async () => {
    const writer = createWriter("page-1", new Y.Doc(), 10_000);

    writer.save(new Uint8Array([0, 0]));
    writer.createNow();
    writer.remove();
    await settle();

    expect(await readPages()).toEqual([]);

    writer.save(new Uint8Array([0, 0]));
    writer.createNow();
    await settle();

    expect(await readPages()).toEqual(["page-1"]);
  });

  it("isWritten: false, пока запись не закоммичена и пока дописывание в полёте", async () => {
    const writer = createWriter("page-1");

    writer.save(new Uint8Array([0, 0]));

    expect(writer.isWritten()).toBe(false);

    writer.createNow();

    expect(writer.isWritten()).toBe(false);

    await settle();

    expect(writer.isWritten()).toBe(true);

    writer.save(new Uint8Array([0, 0]));

    expect(writer.isWritten()).toBe(false);

    await settle();

    expect(writer.isWritten()).toBe(true);
  });

  it("remove() после adopt сразу снимает прочитанное: обновление комнаты после него записи не заводит", async () => {
    await createCopy(getKey("previous"), new Uint8Array([0, 0]));

    const read = await readLocalCopies({
      userId: USER_ID,
      documentKey: DOCUMENT_KEY,
    });
    const writer = createWriter("page-1");

    writer.adopt(read);

    expect(writer.hasCopy()).toBe(true);

    writer.remove();

    expect(writer.hasCopy()).toBe(false);

    await settle(150);

    expect(await readPages()).toEqual([]);
  });

  it("запись, перехваченную другой страницей, страница пишет заново", async () => {
    const document = new Y.Doc();

    document.getText("t").insert(0, "a");

    const first = createWriter("page-1", document);

    first.save(null);
    first.createNow();
    await settle();

    const [taken] = await readLocalCopies({
      userId: USER_ID,
      documentKey: DOCUMENT_KEY,
    });
    const second = createWriter("page-2");

    second.adopt(taken === undefined ? [] : [taken]);
    await settle(100);

    const after = await readLocalCopies({
      userId: USER_ID,
      documentKey: DOCUMENT_KEY,
    });
    const restored = after.find(({ pageId }) => pageId === "page-1");

    expect(after.map(({ pageId }) => pageId).sort()).toEqual([
      "page-1",
      "page-2",
    ]);
    expect(restored?.revision).not.toBe(taken?.revision);
  });
});
