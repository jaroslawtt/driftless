// IDBKeyRange и прочие глобали IndexedDB; база — новая IDBFactory на тест.
import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { type LocalCopyKey } from "../../types/types";
import {
  appendLocalUpdates,
  createLocalCopy,
  deleteLocalCopies,
  discardLocalCopies,
  moveLocalCopy,
  readLocalCopies,
} from "./local-copy-store.package";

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

  it("discardLocalCopies: своя запись без условия и прочитанные при неизменном revision — в одной транзакции", async () => {
    await createCopy(getKey("own"), new Uint8Array([0, 0]));
    await createCopy(getKey("page-1"), new Uint8Array([0, 0]));
    await createCopy(getKey("page-2"), new Uint8Array([0, 0]));

    const read = await readLocalCopies({
      userId: USER_ID,
      documentKey: DOCUMENT_KEY,
    });

    // Своя запись меняется после чтения: удаляется всё равно.
    await appendLocalUpdates({
      key: getKey("own"),
      updates: [],
      knownClientIds: [8],
    });
    // Вторая вкладка пишет после чтения: её запись остаётся.
    await appendLocalUpdates({
      key: getKey("page-2"),
      updates: [],
      knownClientIds: [9],
    });

    expect(await discardLocalCopies({ own: getKey("own"), read })).toEqual([
      getKey("page-1"),
    ]);

    const left = await readLocalCopies({
      userId: USER_ID,
      documentKey: DOCUMENT_KEY,
    });

    expect(left.map(({ pageId }) => pageId)).toEqual(["page-2"]);
  });

  it("свою запись страница удаляет без условия", async () => {
    await createCopy(getKey("page-1"), new Uint8Array([0, 0]));

    expect(
      await discardLocalCopies({ own: getKey("page-1"), read: [] }),
    ).toEqual([]);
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
    expect(await deleteLocalCopies([])).toBeNull();
    expect(
      await discardLocalCopies({ own: getKey("page-1"), read: [] }),
    ).toBeNull();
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

// Кладёт значение в store в обход пакета: так в базе оказывается то, что
// записала другая версия приложения или кто-то ещё.
const putRaw = (store: "copies" | "updates", value: unknown): Promise<void> => {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("driftless-local-copies", 1);

    request.onsuccess = (): void => {
      const database = request.result;
      const transaction = database.transaction(store, "readwrite");

      transaction.objectStore(store).put(value);
      transaction.oncomplete = (): void => {
        database.close();
        resolve();
      };
    };
    request.onerror = (): void => {
      reject(request.error ?? new Error("open"));
    };
  });
};

describe("local-copies: прочитанное проверяется схемой", () => {
  it("голова с не-целыми client id и обновление не байтами — не запись", async () => {
    await createCopy(getKey("page-1"), new Uint8Array([0, 0]));
    await createCopy(getKey("page-2"), new Uint8Array([0, 0]));
    await createCopy(getKey("page-3"), new Uint8Array([0, 0]));

    const [head] = await readLocalCopies({
      userId: USER_ID,
      documentKey: DOCUMENT_KEY,
    });

    await putRaw("copies", {
      ...getKey("page-2"),
      knownClientIds: ["7", 1.5],
      revision: head?.revision ?? 0,
      schemaVersion: "v1",
      updatedAt: 0,
      nextSequence: 1,
      entries: 1,
    });
    await putRaw("updates", {
      ...getKey("page-3"),
      sequence: 0,
      update: "AAA=",
    });

    expect(
      (
        await readLocalCopies({ userId: USER_ID, documentKey: DOCUMENT_KEY })
      ).map(({ pageId }) => pageId),
    ).toEqual(["page-1"]);
    expect(
      await appendLocalUpdates({
        key: getKey("page-2"),
        updates: [new Uint8Array([0, 0])],
        knownClientIds: [],
      }),
    ).toBe(false);
  });
});

describe("local-copies: открытие заблокировано", () => {
  it("onblocked: функции не бросают и не ждут, чтение пустое; открытие, пришедшее позже, закрывается", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const close = vi.fn();
    const request = {
      result: { close },
    } as unknown as IDBOpenDBRequest;

    vi.stubGlobal("indexedDB", {
      open: (): IDBOpenDBRequest => request,
    });

    const reading = readLocalCopies({
      userId: USER_ID,
      documentKey: DOCUMENT_KEY,
    });

    request.onblocked?.(new Event("blocked") as IDBVersionChangeEvent);

    expect(await reading).toEqual([]);
    expect(warn).toHaveBeenCalled();

    request.onsuccess?.(new Event("success"));

    expect(close).toHaveBeenCalledOnce();
  });
});

// Черновик (ADR-0014, решение 5; тикет offline-resilience/02): запись
// `draft:<id>` несёт ключ создания, флаг неуверенного создания и client id
// пустого черновика; после создания переносится под `document:<id>`.
describe("local-copies: черновик", () => {
  const DRAFT_KEY = "draft:7d1c2b3a-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
  const DRAFT = {
    draftKey: "0b5c3f7e-8d1a-4c2b-9e6f-1a2b3c4d5e6f",
    hasUncertainCreate: true,
    draftClientId: 42,
  };
  const draftKey: LocalCopyKey = {
    userId: USER_ID,
    documentKey: DRAFT_KEY,
    pageId: "page",
  };

  it("поля черновика пишутся и читаются; дописывание их переписывает", async () => {
    const doc = new Y.Doc();

    doc.getText("t").insert(0, "a");
    await createLocalCopy({
      ...draftKey,
      base: Y.encodeStateAsUpdate(doc),
      knownClientIds: [],
      schemaVersion: "v1",
      draft: { ...DRAFT, hasUncertainCreate: false },
    });

    const [created] = await readLocalCopies({
      userId: USER_ID,
      documentKey: DRAFT_KEY,
    });

    expect(created?.draft).toEqual({ ...DRAFT, hasUncertainCreate: false });

    expect(
      await appendLocalUpdates({
        key: draftKey,
        updates: [],
        knownClientIds: [],
        draft: DRAFT,
      }),
    ).toBe(true);

    const [appended] = await readLocalCopies({
      userId: USER_ID,
      documentKey: DRAFT_KEY,
    });

    expect(appended?.draft).toEqual(DRAFT);
    expect(
      getText([
        appended?.base ?? new Uint8Array(),
        ...(appended?.updates ?? []),
      ]),
    ).toBe("a");
  });

  it("перенос под document:<id>: голова и обновления в новом ключе, без полей черновика; под draft:<id> ничего", async () => {
    const doc = new Y.Doc();
    const updates: Uint8Array[] = [];

    doc.getText("t").insert(0, "a");
    await createLocalCopy({
      ...draftKey,
      base: Y.encodeStateAsUpdate(doc),
      knownClientIds: [9],
      schemaVersion: "v1",
      draft: DRAFT,
    });
    doc.on("update", (update: Uint8Array) => {
      updates.push(update);
    });
    doc.getText("t").insert(1, "b");
    await appendLocalUpdates({ key: draftKey, updates, knownClientIds: [9] });
    // Обновление, оставшееся под ключом документа от прежней записи: перенос
    // его убирает, а не читает как часть новой.
    await putRaw("updates", {
      ...draftKey,
      documentKey: DOCUMENT_KEY,
      sequence: 7,
      update: new Uint8Array([1, 2, 3]),
    });

    expect(await countRaw("updates")).toBe(3);
    expect(
      await moveLocalCopy({ key: draftKey, documentKey: DOCUMENT_KEY }),
    ).toBe(true);
    // Под draft:<id> обновлений не осталось, под документом — только его два.
    expect(await countRaw("updates")).toBe(2);

    expect(
      await readLocalCopies({ userId: USER_ID, documentKey: DRAFT_KEY }),
    ).toEqual([]);

    const [moved] = await readLocalCopies({
      userId: USER_ID,
      documentKey: DOCUMENT_KEY,
    });

    expect(moved).toMatchObject({
      userId: USER_ID,
      documentKey: DOCUMENT_KEY,
      pageId: "page",
      knownClientIds: [9],
    });
    expect(moved?.draft).toBeUndefined();
    expect(
      getText([moved?.base ?? new Uint8Array(), ...(moved?.updates ?? [])]),
    ).toBe("ab");

    // Дописывание после переноса идёт в новый ключ.
    expect(
      await appendLocalUpdates({
        key: { ...draftKey, documentKey: DOCUMENT_KEY },
        updates: [],
        knownClientIds: [9],
      }),
    ).toBe(true);
  });

  it.each([
    ["draftKey не UUID", { ...DRAFT, draftKey: "x" }],
    ["draftClientId не целое", { ...DRAFT, draftClientId: 1.5 }],
    ["hasUncertainCreate не boolean", { ...DRAFT, hasUncertainCreate: "yes" }],
  ])("голова черновика, где %s, — не запись", async (_name, draft) => {
    await createLocalCopy({
      ...draftKey,
      base: new Uint8Array([0, 0]),
      knownClientIds: [],
      schemaVersion: "v1",
      draft: DRAFT,
    });
    await putRaw("copies", {
      ...draftKey,
      knownClientIds: [],
      revision: 1,
      schemaVersion: "v1",
      updatedAt: 0,
      nextSequence: 1,
      entries: 1,
      draft,
    });

    expect(
      await readLocalCopies({ userId: USER_ID, documentKey: DRAFT_KEY }),
    ).toEqual([]);
  });

  it("перенос записи, которой нет, отвечает false и ничего не создаёт", async () => {
    expect(
      await moveLocalCopy({ key: draftKey, documentKey: DOCUMENT_KEY }),
    ).toBe(false);
    expect(
      await readLocalCopies({ userId: USER_ID, documentKey: DOCUMENT_KEY }),
    ).toEqual([]);
  });
});

describe("local-copies: generation of the record (ADR-0017, decision 6)", () => {
  const GENERATION = "11111111-2222-4333-8444-555555555555";

  const makeDoc = (): { base: Uint8Array; doc: Y.Doc } => {
    const doc = new Y.Doc();

    doc.getText("t").insert(0, "a");

    return { base: Y.encodeStateAsUpdate(doc), doc };
  };

  it("the generation is stored with the record, read back, kept by an append and by a move; a record without one reads as none", async () => {
    const { base, doc } = makeDoc();
    const key = getKey("tagged");

    await createLocalCopy({
      ...key,
      base,
      knownClientIds: [7],
      schemaVersion: "v1",
      generation: GENERATION,
    });
    await createCopy(getKey("legacy"), base);

    const updates: Uint8Array[] = [];

    doc.on("update", (update: Uint8Array) => {
      updates.push(update);
    });
    doc.getText("t").insert(1, "b");
    await appendLocalUpdates({ key, updates, knownClientIds: [7, 8] });

    const copies = await readLocalCopies({
      userId: USER_ID,
      documentKey: DOCUMENT_KEY,
    });
    const byPage = new Map(copies.map((copy) => [copy.pageId, copy]));

    expect(byPage.get("tagged")?.generation).toBe(GENERATION);
    expect(byPage.get("legacy")?.generation).toBeUndefined();
    expect(byPage.get("legacy")).not.toHaveProperty("generation");

    const draftKey = {
      userId: USER_ID,
      documentKey: "draft:7d1c2b3a-4e5f-4a6b-8c7d-9e0f1a2b3c4d",
      pageId: "moving",
    } as const;

    await createLocalCopy({
      ...draftKey,
      base,
      knownClientIds: [7],
      schemaVersion: "v1",
      generation: GENERATION,
    });
    await moveLocalCopy({ key: draftKey, documentKey: DOCUMENT_KEY });

    const moved = (
      await readLocalCopies({ userId: USER_ID, documentKey: DOCUMENT_KEY })
    ).find(({ pageId }) => pageId === "moving");

    expect(moved?.generation).toBe(GENERATION);
  });

  it("a stored generation that is not a UUID makes the head no record", async () => {
    const { base } = makeDoc();

    await createLocalCopy({
      ...getKey("bad"),
      base,
      knownClientIds: [7],
      schemaVersion: "v1",
      generation: "not-a-uuid",
    });

    expect(
      await readLocalCopies({ userId: USER_ID, documentKey: DOCUMENT_KEY }),
    ).toEqual([]);
  });
});
