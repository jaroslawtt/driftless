// IDBKeyRange и прочие глобали IndexedDB; база — новая IDBFactory на тест.
import "fake-indexeddb/auto";
import { IDBDatabase, IDBFactory, IDBObjectStore } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import {
  appendLocalUpdates,
  createLocalCopy,
  readLocalCopies,
} from "./libs/packages/local-copy-store/local-copy-store";
import { type LocalCopyKey, type LocalCopyWriter } from "./libs/types/types";
import {
  countLocalCopiesOfUser,
  createLocalCopyWriter,
  deleteLastUser,
  deleteLocalCopiesOfUser,
  listenForLocalCopyChanges,
  readDocumentIdsWithLocalCopies,
  readLastUser,
  refreshLastUser,
  writeLastUser,
} from "./local-copies.package";

// Запись страницы (ADR-0014 и его «Уточнение 2026-10-27»): запись заводится
// через createDelay, дописывается по порядку, снимается по ack, пишется
// заново, когда её перехватила другая страница. Поддельные только
// setTimeout/clearTimeout: fake-indexeddb планирует свою работу через
// setImmediate, и она идёт сама.

const USER_ID = "user-a";
const DOCUMENT_KEY = "document:0b8f2c1e-5d4a-4f3b-9c2d-1e0f9a8b7c6d";
const CREATE_DELAY = 1000;

const getKey = (pageId: string): LocalCopyKey => ({
  userId: USER_ID,
  documentKey: DOCUMENT_KEY,
  pageId,
});

const read = (): ReturnType<typeof readLocalCopies> => {
  return readLocalCopies({ userId: USER_ID, documentKey: DOCUMENT_KEY });
};

const readPages = async (): Promise<string[]> => {
  return (await read()).map(({ pageId }) => pageId).sort();
};

// Очередь записи пуста, и всё поставленное в IndexedDB закоммичено.
const flush = async (): Promise<void> => {
  for (let index = 0; index < 20; index += 1) {
    await new Promise<void>((resolve) => {
      setImmediate(resolve);
    });
  }
};

const writers: LocalCopyWriter[] = [];

const createWriter = (
  pageId: string,
  document = new Y.Doc(),
): LocalCopyWriter => {
  const writer = createLocalCopyWriter({
    key: getKey(pageId),
    document,
    knownClientIds: new Set([7]),
    schemaVersion: "v1",
    onStateChange: () => undefined,
  });

  writer.attach();
  writers.push(writer);

  return writer;
};

// Запись страницы page-1 с текстом «a» уже в store.
const createWritten = async (): Promise<LocalCopyWriter> => {
  const document = new Y.Doc();

  document.getText("t").insert(0, "a");

  const writer = createWriter("page-1", document);

  writer.save(null);
  writer.createNow();
  await flush();

  return writer;
};

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});

afterEach(() => {
  for (const writer of writers.splice(0)) {
    writer.detach();
  }

  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("local-copies: запись страницы", () => {
  it("запись появляется не раньше createDelay: правка, подтверждённая за это время, ничего не пишет", async () => {
    const writer = createWriter("page-1");

    writer.save(new Uint8Array([0, 0]));
    await vi.advanceTimersByTimeAsync(CREATE_DELAY - 1);
    await flush();

    expect(await readPages()).toEqual([]);

    writer.remove();
    await vi.advanceTimersByTimeAsync(CREATE_DELAY);
    await flush();

    expect(await readPages()).toEqual([]);

    writer.save(new Uint8Array([0, 0]));
    await vi.advanceTimersByTimeAsync(CREATE_DELAY);
    await flush();

    expect(await readPages()).toEqual(["page-1"]);
  });

  it("createNow пишет сразу; create, поставленный до remove, не пишет", async () => {
    const writer = createWriter("page-1");

    writer.save(new Uint8Array([0, 0]));
    writer.createNow();
    writer.remove();
    await flush();

    expect(await readPages()).toEqual([]);

    writer.save(new Uint8Array([0, 0]));
    writer.createNow();
    await flush();

    expect(await readPages()).toEqual(["page-1"]);
  });

  it("isWritten: false, пока запись не закоммичена и пока дописывание в полёте", async () => {
    const writer = createWriter("page-1");

    writer.save(new Uint8Array([0, 0]));

    expect(writer.isWritten()).toBe(false);

    writer.createNow();

    expect(writer.isWritten()).toBe(false);

    await flush();

    expect(writer.isWritten()).toBe(true);

    writer.save(new Uint8Array([0, 0]));

    expect(writer.isWritten()).toBe(false);

    await flush();

    expect(writer.isWritten()).toBe(true);
  });

  it("запись есть, дописывание и новая запись упираются в QuotaExceededError: isWritten false", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);

    const writer = await createWritten();

    expect(writer.isWritten()).toBe(true);

    const { IDBObjectStore } = await import("fake-indexeddb");

    vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    writer.save(new Uint8Array([0, 0]));
    await flush();

    expect(writer.isWritten()).toBe(false);
    expect(writer.hasCopy()).toBe(false);
  });

  it("remove() после adopt сразу снимает прочитанное: обновление комнаты после него записи не заводит", async () => {
    await createLocalCopy({
      ...getKey("previous"),
      base: new Uint8Array([0, 0]),
      knownClientIds: [7],
      schemaVersion: "v1",
    });

    const writer = createWriter("page-1");

    writer.adopt({ applied: await read(), rejected: [] });

    expect(writer.hasCopy()).toBe(true);

    writer.remove();

    expect(writer.hasCopy()).toBe(false);

    await flush();

    expect(await readPages()).toEqual([]);
  });

  it("adopt удаляет записи, которые страница не смогла применить; без применённых своей записи не заводит", async () => {
    await createLocalCopy({
      ...getKey("broken"),
      base: new Uint8Array([1, 2, 3]),
      knownClientIds: [],
      schemaVersion: "v1",
    });

    const writer = createWriter("page-1");

    writer.adopt({ applied: [], rejected: await read() });
    await flush();

    expect(writer.hasCopy()).toBe(false);
    expect(await readPages()).toEqual([]);
  });

  it("запись, перехваченную другой страницей этой вкладки, страница пишет заново", async () => {
    await createWritten();

    const [taken] = await read();
    const second = createWriter("page-2");

    second.adopt({ applied: taken === undefined ? [] : [taken], rejected: [] });
    await flush();

    const after = await read();

    expect(after.map(({ pageId }) => pageId).sort()).toEqual([
      "page-1",
      "page-2",
    ]);
    expect(after.find(({ pageId }) => pageId === "page-1")?.revision).not.toBe(
      taken?.revision,
    );
  });

  it("сообщение другой вкладки (BroadcastChannel) о перехваченной записи — страница пишет её заново", async () => {
    await createWritten();

    const [taken] = await read();
    const otherTab = new BroadcastChannel("driftless-local-copies");

    await createLocalCopy({
      ...getKey("page-2"),
      base: new Uint8Array([0, 0]),
      knownClientIds: [],
      schemaVersion: "v1",
    });
    otherTab.postMessage({ type: "taken", keys: [getKey("page-1")] });
    await vi.waitFor(async () => {
      expect(
        (await read()).find(({ pageId }) => pageId === "page-1")?.revision,
      ).not.toBe(taken?.revision);
    });
    otherTab.close();
  });

  it("после Discard сообщение о перехваченной записи её не пишет", async () => {
    const writer = await createWritten();

    await writer.discard();

    const otherTab = new BroadcastChannel("driftless-local-copies");

    otherTab.postMessage({ type: "taken", keys: [getKey("page-1")] });
    await new Promise<void>((resolve) => {
      setImmediate(resolve);
    });
    await flush();
    otherTab.close();

    expect(await readPages()).toEqual([]);
  });

  it("close(): запись остаётся как есть, дальше ничего не пишется и не удаляется; перехваченная — уже не своя", async () => {
    const writer = await createWritten();
    const [before] = await read();

    writer.close();
    writer.save(new Uint8Array([0, 0]));
    writer.createNow();
    writer.remove();
    await flush();
    expect(writer.isWritten()).toBe(true);

    const otherTab = new BroadcastChannel("driftless-local-copies");

    otherTab.postMessage({ type: "taken", keys: [getKey("page-1")] });
    await vi.advanceTimersByTimeAsync(CREATE_DELAY);
    await flush();
    otherTab.close();

    const [after] = await read();

    expect(after?.revision).toBe(before?.revision);
    expect(after?.updates).toEqual([]);
    expect(writer.isWritten()).toBe(false);
  });

  it("close(): обновления, сделанные до него, дописываются в запись; потом isWritten", async () => {
    const writer = await createWritten();
    const update = new Uint8Array([0, 0]);

    writer.save(update);
    writer.save(update);
    writer.close();

    expect(writer.isWritten()).toBe(false);

    await flush();

    const [after] = await read();

    expect(after?.updates).toHaveLength(2);
    expect(writer.isWritten()).toBe(true);
  });

  it("close() при записи, ждущей своей секунды: запись заводится сразу, со всем Y.Doc", async () => {
    const document = new Y.Doc();
    const writer = createWriter("page-1", document);

    document.getText("t").insert(0, "b");
    writer.save(null);
    writer.close();
    await flush();

    const [copy] = await read();
    const restored = new Y.Doc();

    Y.applyUpdate(restored, copy?.base ?? new Uint8Array([0, 0]));

    expect(restored.getText("t").toString()).toBe("b");
    expect(writer.isWritten()).toBe(true);
  });
});

// «Save as a copy» и выбор без применения копии (тикет offline-resilience/03):
// страница viewer'а, документ в корзине, копия другой версии схемы и
// страница 404 держат прочитанные записи, не применяя их.
describe("local-copies: копия для «Save as a copy»", () => {
  const seed = (pageId: string): Promise<boolean> => {
    return createLocalCopy({
      ...getKey(pageId),
      base: new Uint8Array([0, 0]),
      knownClientIds: [7],
      schemaVersion: "v1",
    });
  };

  it("keep: hasCopy, ничего не пишет; discard удаляет удержанные, кроме изменённой с чтения", async () => {
    await seed("previous");
    await seed("live");

    const writer = createWriter("page-1");

    writer.keep(await read());

    expect(writer.hasCopy()).toBe(true);
    expect(await readPages()).toEqual(["live", "previous"]);

    await appendLocalUpdates({
      key: getKey("live"),
      updates: [new Uint8Array([0, 0])],
      knownClientIds: [7],
    });
    await writer.discard();

    expect(writer.hasCopy()).toBe(false);
    expect(await readPages()).toEqual(["live"]);
  });

  it("collect: своя запись и удержанные с прежним revision; чужая неудержанная и изменённая — нет", async () => {
    await seed("held");
    await seed("changed");

    const held = await read();

    await seed("other");

    const writer = await createWritten();

    writer.keep(held);
    await appendLocalUpdates({
      key: getKey("changed"),
      updates: [new Uint8Array([0, 0])],
      knownClientIds: [7],
    });

    const collected = await writer.collect();

    expect(collected.status).toBe("found");
    expect(
      (collected.status === "found" ? collected.copies : [])
        .map(({ pageId }) => pageId)
        .sort(),
    ).toEqual(["held", "page-1"]);
  });

  it("collect ждёт дописывания в полёте: последнее обновление в собранном", async () => {
    const document = new Y.Doc();
    const writer = createWriter("page-1", document);

    document.getText("t").insert(0, "a");
    writer.save(null);
    writer.createNow();

    const before = Y.encodeStateVector(document);

    document.getText("t").insert(1, "b");
    writer.save(Y.encodeStateAsUpdate(document, before));

    const collected = await writer.collect();
    const [own] = collected.status === "found" ? collected.copies : [];
    const restored = new Y.Doc();

    for (const update of [own?.base, ...(own?.updates ?? [])]) {
      if (update !== undefined) {
        Y.applyUpdate(restored, update);
      }
    }

    expect(restored.getText("t").toString()).toBe("ab");
  });

  it("discard(records): своя запись и переданные, каждая при неизменном revision; остальные остаются", async () => {
    await seed("copied");
    await seed("kept-elsewhere");

    const writer = await createWritten();
    const copied = (await read()).filter(({ pageId }) =>
      ["copied", "page-1"].includes(pageId),
    );

    await writer.discard(copied);

    expect(await readPages()).toEqual(["kept-elsewhere"]);
  });

  it("discard(records): своя запись и переданные удаляются одной транзакцией — чтение между ними невозможно", async () => {
    await seed("copied");

    const writer = await createWritten();
    const copied = await read();
    const transaction = vi.spyOn(IDBDatabase.prototype, "transaction");

    await writer.discard(copied);

    const writes = transaction.mock.calls.filter(
      ([, mode]) => mode === "readwrite",
    );

    expect(writes).toHaveLength(1);
    expect(await readPages()).toEqual([]);
  });

  it("collect: хранилище не ответило (чтение упало) — unavailable, удержанные записи на месте", async () => {
    await seed("held");

    const writer = createWriter("page-1");

    writer.keep(await read());

    const getAll = vi
      .spyOn(IDBObjectStore.prototype, "getAll")
      .mockImplementation(() => {
        throw new DOMException("broken", "UnknownError");
      });

    expect(await writer.collect()).toEqual({ status: "unavailable" });
    expect(writer.hasCopy()).toBe(true);

    getAll.mockRestore();

    expect(await readPages()).toEqual(["held"]);
  });

  it("collect: удержанные записи забрала другая вкладка — none, копии у страницы больше нет", async () => {
    await seed("held");

    const states: boolean[] = [];
    const writer = createLocalCopyWriter({
      key: getKey("page-1"),
      document: new Y.Doc(),
      knownClientIds: new Set([7]),
      schemaVersion: "v1",
      onStateChange: ({ hasCopy }) => {
        states.push(hasCopy);
      },
    });

    writer.keep(await read());

    // Другая вкладка перехватила запись: удалила её и записала свою.
    const taker = createWriter("page-2");

    taker.adopt({ applied: await read(), rejected: [] });
    await vi.waitFor(async () => {
      expect(await readPages()).toEqual(["page-2"]);
    });

    expect(await writer.collect()).toEqual({ status: "none" });
    expect(writer.hasCopy()).toBe(false);
    expect(states).toEqual([true, false]);
  });
});

// Sign out (тикет offline-resilience/04, ADR-0014, решение 7): все записи
// пользователя — головы и обновления — стираются одной транзакцией, страницы
// этого пользователя во всех вкладках перестают писать и стирают свои;
// записи другого пользователя остаются.
describe("local-copies: Sign out", () => {
  const OTHER_USER_ID = "user-b";
  const DRAFT_KEY = "draft:5c3a7b9e-1d2f-4a6b-8c0d-2e4f6a8b0c1d";

  const seedFor = (
    userId: string,
    pageId: string,
    documentKey: LocalCopyKey["documentKey"] = DOCUMENT_KEY,
  ): Promise<boolean> => {
    return createLocalCopy({
      userId,
      documentKey,
      pageId,
      base: new Uint8Array([0, 0]),
      knownClientIds: [7],
      schemaVersion: "v1",
    });
  };

  // Что лежит в store, без схем: голова или обновление, оставшееся без
  // головы, тоже видно.
  const readRaw = async (
    storeName: "copies" | "meta" | "updates",
  ): Promise<unknown[]> => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("driftless-local-copies", 1);

      request.onsuccess = (): void => {
        resolve(request.result);
      };
      request.onerror = (): void => {
        reject(request.error ?? new Error("open failed"));
      };
    });

    try {
      return await new Promise<unknown[]>((resolve, reject) => {
        const request = database
          .transaction(storeName, "readonly")
          .objectStore(storeName)
          .getAll();

        request.onsuccess = (): void => {
          resolve(request.result);
        };
        request.onerror = (): void => {
          reject(request.error ?? new Error("read failed"));
        };
      });
    } finally {
      database.close();
    }
  };

  const getUserIds = (values: unknown[]): string[] => {
    return values
      .map((value) =>
        typeof value === "object" && value !== null && "userId" in value
          ? String(value.userId)
          : "",
      )
      .sort();
  };

  it("countLocalCopiesOfUser: число документов, а не страниц; чужие не считаются; пусто — 0", async () => {
    expect(await countLocalCopiesOfUser(USER_ID)).toBe(0);

    await seedFor(USER_ID, "page-1");
    await seedFor(USER_ID, "page-2");
    await seedFor(USER_ID, "page-3", DRAFT_KEY);
    await seedFor(OTHER_USER_ID, "page-4");

    expect(await countLocalCopiesOfUser(USER_ID)).toBe(2);
    expect(await countLocalCopiesOfUser(OTHER_USER_ID)).toBe(1);
  });

  it("deleteLocalCopiesOfUser: головы и обновления этого пользователя удалены, другого — на месте", async () => {
    const writer = await createWritten();

    writer.save(new Uint8Array([0, 0]));
    await vi.waitFor(async () => {
      expect(await readRaw("updates")).toHaveLength(2);
    });
    await seedFor(USER_ID, "page-2", DRAFT_KEY);
    await seedFor(OTHER_USER_ID, "page-3");

    expect(await deleteLocalCopiesOfUser(USER_ID)).toBe(true);

    expect(getUserIds(await readRaw("copies"))).toEqual([OTHER_USER_ID]);
    expect(getUserIds(await readRaw("updates"))).toEqual([OTHER_USER_ID]);
    expect(await countLocalCopiesOfUser(USER_ID)).toBe(0);
  });

  it("deleteLocalCopiesOfUser: страница этого пользователя в этой вкладке больше ничего не пишет; страница другого пишет дальше; другие вкладки слышат signed-out", async () => {
    const otherTab = new BroadcastChannel("driftless-local-copies");
    const heard: unknown[] = [];

    otherTab.onmessage = (event: MessageEvent<unknown>): void => {
      heard.push(event.data);
    };

    const writer = await createWritten();
    const states: boolean[] = [];
    const otherWriter = createLocalCopyWriter({
      key: { userId: OTHER_USER_ID, documentKey: DOCUMENT_KEY, pageId: "p" },
      document: new Y.Doc(),
      knownClientIds: new Set([7]),
      schemaVersion: "v1",
      onStateChange: ({ hasCopy }) => {
        states.push(hasCopy);
      },
    });

    otherWriter.attach();
    writers.push(otherWriter);

    expect(await deleteLocalCopiesOfUser(USER_ID)).toBe(true);
    // `changed` — от записи, заведённой createWritten до выхода
    // (тикет offline-resilience/05); удаление после signed-out его не шлёт.
    await vi.waitFor(() => {
      expect(heard).toEqual([
        { type: "changed", userId: USER_ID },
        { type: "signed-out", userId: USER_ID },
      ]);
    });
    otherTab.close();

    expect(writer.hasCopy()).toBe(false);

    // Правка после signed-out: запись страницы не появляется. collect()
    // ждёт всю очередь писателя, так что проверка ниже идёт после любой
    // записи, которую он мог бы поставить (ревью PR #84: без этого проверка
    // проходила и без isStopped).
    writer.save(new Uint8Array([0, 0]));
    writer.createNow();
    await vi.advanceTimersByTimeAsync(CREATE_DELAY);
    await writer.collect();
    otherWriter.save(null);
    otherWriter.createNow();
    await otherWriter.collect();

    expect(getUserIds(await readRaw("copies"))).toEqual([OTHER_USER_ID]);
    expect(states).toEqual([true]);
  });

  it("signed-out из другой вкладки: страница стирает свою запись и больше ничего не пишет; страница другого userId — пишет дальше", async () => {
    const writer = await createWritten();
    const otherWriter = createLocalCopyWriter({
      key: { userId: OTHER_USER_ID, documentKey: DOCUMENT_KEY, pageId: "p" },
      document: new Y.Doc(),
      knownClientIds: new Set([7]),
      schemaVersion: "v1",
      onStateChange: () => undefined,
    });

    otherWriter.attach();
    writers.push(otherWriter);
    otherWriter.save(null);
    otherWriter.createNow();
    await vi.waitFor(async () => {
      expect(getUserIds(await readRaw("copies"))).toEqual([
        USER_ID,
        OTHER_USER_ID,
      ]);
    });

    const otherTab = new BroadcastChannel("driftless-local-copies");

    // Сообщение без userId разбирается раньше следующего и ничего не
    // трогает.
    otherTab.postMessage({ type: "signed-out" });
    otherTab.postMessage({ type: "signed-out", userId: USER_ID });
    await vi.waitFor(async () => {
      expect(getUserIds(await readRaw("copies"))).toEqual([OTHER_USER_ID]);
    });
    otherTab.close();

    expect(getUserIds(await readRaw("updates"))).toEqual([OTHER_USER_ID]);
    expect(writer.hasCopy()).toBe(false);
    expect(otherWriter.hasCopy()).toBe(true);

    writer.save(new Uint8Array([0, 0]));
    writer.createNow();
    await vi.advanceTimersByTimeAsync(CREATE_DELAY);
    otherWriter.save(new Uint8Array([0, 0]));
    await vi.waitFor(async () => {
      expect(await readRaw("updates")).toHaveLength(2);
    });

    // Дописывание другого пользователя, поставленное позже, закоммичено, а
    // записи этого пользователя так и нет.
    expect(getUserIds(await readRaw("copies"))).toEqual([OTHER_USER_ID]);
  });

  it("signed-out стирает и удержанные записи страницы (keep), не подписанной на перехват", async () => {
    await seedFor(USER_ID, "held");

    const writer = createLocalCopyWriter({
      key: getKey("page-1"),
      document: new Y.Doc(),
      knownClientIds: new Set([7]),
      schemaVersion: "v1",
      onStateChange: () => undefined,
    });

    writer.keep(await read());
    writer.attach();
    writers.push(writer);

    expect(writer.hasCopy()).toBe(true);

    const otherTab = new BroadcastChannel("driftless-local-copies");

    otherTab.postMessage({ type: "signed-out", userId: USER_ID });
    await vi.waitFor(() => {
      expect(writer.hasCopy()).toBe(false);
    });
    otherTab.close();
  });

  it("signed-out говорит странице (onSignedOut) один раз, и в этой вкладке, и из другой; страница другого userId не слышит", async () => {
    const signedOut: string[] = [];
    const make = (userId: string, pageId: string): LocalCopyWriter => {
      const made = createLocalCopyWriter({
        key: { userId, documentKey: DOCUMENT_KEY, pageId },
        document: new Y.Doc(),
        knownClientIds: new Set([7]),
        schemaVersion: "v1",
        onStateChange: () => undefined,
        onSignedOut: () => {
          signedOut.push(`${userId}:${pageId}`);
        },
      });

      made.attach();
      writers.push(made);

      return made;
    };

    make(USER_ID, "here");
    make(OTHER_USER_ID, "other");

    expect(await deleteLocalCopiesOfUser(USER_ID)).toBe(true);
    expect(signedOut).toEqual([`${USER_ID}:here`]);

    const otherTab = new BroadcastChannel("driftless-local-copies");

    otherTab.postMessage({ type: "signed-out", userId: OTHER_USER_ID });
    otherTab.postMessage({ type: "signed-out", userId: USER_ID });
    await vi.waitFor(() => {
      expect(signedOut).toEqual([`${USER_ID}:here`, `${OTHER_USER_ID}:other`]);
    });
    otherTab.close();
  });

  it("последний вошедший пользователь (meta): запись, чтение, чужая форма — null; Sign out стирает только своего", async () => {
    expect(await readLastUser()).toEqual({ user: null });

    expect(
      await writeLastUser({ userId: USER_ID, email: "ada@example.com" }),
    ).toBe(true);
    expect(await readLastUser()).toEqual({
      user: { userId: USER_ID, email: "ada@example.com" },
    });

    expect(await deleteLocalCopiesOfUser(OTHER_USER_ID)).toBe(true);
    expect(await readLastUser()).toEqual({
      user: { userId: USER_ID, email: "ada@example.com" },
    });

    expect(await deleteLocalCopiesOfUser(USER_ID)).toBe(true);
    expect(await readLastUser()).toEqual({ user: null });
    expect(await readRaw("meta")).toEqual([]);
  });

  // Ревью PR #84: страница, нарисованная для прежнего пользователя (Back,
  // открытая вкладка), не затирает того, кто вошёл позже.
  it("refreshLastUser: пишет в пустую meta и обновляет того же userId; другого пользователя не трогает", async () => {
    const ada = { userId: USER_ID, email: "ada@example.com" };
    const grace = { userId: OTHER_USER_ID, email: "grace@example.com" };

    expect(await refreshLastUser(ada)).toBe(true);
    expect(await readLastUser()).toEqual({ user: ada });

    expect(
      await refreshLastUser({ userId: USER_ID, email: "ada@new.example" }),
    ).toBe(true);
    expect(await readLastUser()).toEqual({
      user: { userId: USER_ID, email: "ada@new.example" },
    });

    expect(await refreshLastUser(grace)).toBe(false);
    expect(await readLastUser()).toEqual({
      user: { userId: USER_ID, email: "ada@new.example" },
    });

    // Вход пишет поверх кого угодно.
    expect(await writeLastUser(grace)).toBe(true);
    expect(await readLastUser()).toEqual({ user: grace });
  });

  // Ревью безопасности PR #84: meta этого пользователя уходит отдельной
  // операцией, даже когда удаление записей не удалось.
  it("deleteLastUser: удаляет meta только этого пользователя; удаление записей упало — meta всё равно очищена", async () => {
    const ada = { userId: USER_ID, email: "ada@example.com" };

    await writeLastUser(ada);
    expect(await deleteLastUser(OTHER_USER_ID)).toBe(true);
    expect(await readLastUser()).toEqual({ user: ada });

    await seedFor(USER_ID, "page-1");
    vi.spyOn(console, "warn").mockImplementation(() => undefined);

    const deleteRecords = IDBObjectStore.prototype.delete;

    vi.spyOn(IDBObjectStore.prototype, "delete").mockImplementation(function (
      this: IDBObjectStore,
      query: IDBKeyRange | IDBValidKey,
    ) {
      if (this.name === "copies") {
        throw new DOMException("quota", "QuotaExceededError");
      }

      return deleteRecords.call(this, query);
    });

    expect(await deleteLocalCopiesOfUser(USER_ID)).toBe(false);
    expect(await readLastUser()).toEqual({ user: ada });
    expect(await deleteLastUser(USER_ID)).toBe(true);
    expect(await readLastUser()).toEqual({ user: null });
    expect(getUserIds(await readRaw("copies"))).toEqual([USER_ID]);
  });

  it("meta не по схеме — пользователя нет", async () => {
    await writeLastUser({ userId: USER_ID, email: "ada@example.com" });

    const database = await new Promise<IDBDatabase>((resolve) => {
      const request = indexedDB.open("driftless-local-copies", 1);

      request.onsuccess = (): void => {
        resolve(request.result);
      };
    });

    await new Promise<void>((resolve) => {
      const transaction = database.transaction("meta", "readwrite");

      transaction.objectStore("meta").put({ userId: 1 }, "lastUser");
      transaction.oncomplete = (): void => {
        resolve();
      };
    });
    database.close();

    expect(await readLastUser()).toEqual({ user: null });
  });

  it("IndexedDB недоступен: count и чтение meta — null, удаление и запись — false, без исключений", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.stubGlobal("indexedDB", undefined);

    expect(await countLocalCopiesOfUser(USER_ID)).toBeNull();
    expect(await deleteLocalCopiesOfUser(USER_ID)).toBe(false);
    expect(await readLastUser()).toBeNull();
    expect(
      await writeLastUser({ userId: USER_ID, email: "ada@example.com" }),
    ).toBe(false);
    expect(
      await refreshLastUser({ userId: USER_ID, email: "ada@example.com" }),
    ).toBe(false);
    expect(await deleteLastUser(USER_ID)).toBe(false);
  });
});

// Экран Documents (ADR-0014, решение 9; тикет offline-resilience/05):
// документы пользователя с записями и сообщение `changed`, по которому он
// читает их снова.
describe("local-copies: пометка на экране Documents", () => {
  const OTHER_USER_ID = "user-b";
  const DOCUMENT_ID = "0b8f2c1e-5d4a-4f3b-9c2d-1e0f9a8b7c6d";
  const SECOND_DOCUMENT_ID = "6a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
  const DRAFT_KEY = "draft:5c3a7b9e-1d2f-4a6b-8c0d-2e4f6a8b0c1d";

  const seedFor = (
    userId: string,
    pageId: string,
    documentKey: LocalCopyKey["documentKey"],
  ): Promise<boolean> => {
    return createLocalCopy({
      userId,
      documentKey,
      pageId,
      base: new Uint8Array([0, 0]),
      knownClientIds: [7],
      schemaVersion: "v1",
    });
  };

  // Слушатели этой вкладки и сообщения, которые слышит другая вкладка.
  const listen = (
    userId = USER_ID,
  ): {
    changes: () => number;
    signOuts: () => number;
    otherTab: unknown[];
    stop: () => void;
  } => {
    let changes = 0;
    let signOuts = 0;
    const otherTab: unknown[] = [];
    const channel = new BroadcastChannel("driftless-local-copies");

    channel.onmessage = (event: MessageEvent<unknown>): void => {
      otherTab.push(event.data);
    };

    const stopListening = listenForLocalCopyChanges({
      userId,
      onChanged: () => {
        changes += 1;
      },
      onSignedOut: () => {
        signOuts += 1;
      },
    });

    return {
      changes: (): number => changes,
      signOuts: (): number => signOuts,
      otherTab,
      stop: (): void => {
        stopListening();
        channel.close();
      },
    };
  };

  const CHANGED = { type: "changed", userId: USER_ID };

  it("readDocumentIdsWithLocalCopies: id документов этого пользователя, по одному на документ; черновики и чужие — нет", async () => {
    expect(await readDocumentIdsWithLocalCopies(USER_ID)).toEqual(new Set());

    await seedFor(USER_ID, "page-1", `document:${DOCUMENT_ID}`);
    await seedFor(USER_ID, "page-2", `document:${DOCUMENT_ID}`);
    await seedFor(USER_ID, "page-3", `document:${SECOND_DOCUMENT_ID}`);
    await seedFor(USER_ID, "page-4", DRAFT_KEY);
    await seedFor(OTHER_USER_ID, "page-5", "document:other-document");

    expect(await readDocumentIdsWithLocalCopies(USER_ID)).toEqual(
      new Set([DOCUMENT_ID, SECOND_DOCUMENT_ID]),
    );
    expect(await readDocumentIdsWithLocalCopies(OTHER_USER_ID)).toEqual(
      new Set(["other-document"]),
    );
  });

  it("readDocumentIdsWithLocalCopies: без IndexedDB — null, без исключений", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.stubGlobal("indexedDB", undefined);

    expect(await readDocumentIdsWithLocalCopies(USER_ID)).toBeNull();
  });

  it("changed: запись заведена и снята — слышат эта вкладка и другие; дописывание обновлений — нет", async () => {
    const heard = listen();
    const writer = createWriter("page-1");

    writer.save(null);
    writer.createNow();
    await flush();

    expect(heard.changes()).toBe(1);

    writer.save(new Uint8Array([0, 0]));
    writer.save(new Uint8Array([0, 0]));
    await flush();

    expect(heard.changes()).toBe(1);

    writer.remove();
    await flush();

    expect(heard.changes()).toBe(2);
    // Сообщения приходят по порядку: второе — от remove, дописывания не
    // сообщали.
    await vi.waitFor(() => {
      expect(heard.otherTab).toEqual([CHANGED, CHANGED]);
    });
    heard.stop();
  });

  it("changed: запись, снятая до своей секунды, ничего не сообщает", async () => {
    const heard = listen();
    const writer = createWriter("page-1");

    writer.save(new Uint8Array([0, 0]));
    writer.remove();
    await vi.advanceTimersByTimeAsync(CREATE_DELAY);
    await flush();

    expect(heard.changes()).toBe(0);
    expect(await readPages()).toEqual([]);
    heard.stop();
  });

  it("changed: страница перехватила запись (adopt) — сообщает", async () => {
    await createWritten();

    const [taken] = await read();
    const heard = listen();
    const second = createWriter("page-2");

    second.adopt({ applied: taken === undefined ? [] : [taken], rejected: [] });
    await flush();

    expect(heard.changes()).toBeGreaterThanOrEqual(1);
    await vi.waitFor(() => {
      expect(heard.otherTab).toContainEqual(CHANGED);
    });
    heard.stop();
  });

  it("changed: черновик не сообщает; перенос записи под document:<id> — сообщает", async () => {
    const heard = listen();
    const writer = createLocalCopyWriter({
      key: { userId: USER_ID, documentKey: DRAFT_KEY, pageId: "page-1" },
      document: new Y.Doc(),
      knownClientIds: new Set([7]),
      schemaVersion: "v1",
      onStateChange: () => undefined,
    });

    writer.attach();
    writers.push(writer);
    await writer.setDraft({
      draftKey: "5c3a7b9e-1d2f-4a6b-8c0d-2e4f6a8b0c1d",
      hasUncertainCreate: true,
      draftClientId: 7,
    });
    await flush();

    expect(heard.changes()).toBe(0);

    writer.moveTo(DOCUMENT_KEY);
    await flush();

    expect(heard.changes()).toBe(1);
    expect(await readPages()).toEqual(["page-1"]);
    await vi.waitFor(() => {
      expect(heard.otherTab).toEqual([CHANGED]);
    });
    heard.stop();
  });

  it("сообщения другой вкладки: changed и signed-out своего пользователя слышны, другого — нет; после stop — ничего", async () => {
    const heard = listen();
    const otherTab = new BroadcastChannel("driftless-local-copies");

    otherTab.postMessage({ type: "changed", userId: OTHER_USER_ID });
    otherTab.postMessage({ type: "signed-out", userId: OTHER_USER_ID });
    otherTab.postMessage({ type: "changed", userId: USER_ID });
    await vi.waitFor(() => {
      expect(heard.changes()).toBe(1);
    });
    otherTab.postMessage({ type: "signed-out", userId: USER_ID });
    await vi.waitFor(() => {
      expect(heard.signOuts()).toBe(1);
    });

    expect(heard.changes()).toBe(1);

    heard.stop();
    otherTab.postMessage({ type: "changed", userId: USER_ID });
    otherTab.postMessage({ type: "signed-out", userId: USER_ID });
    await flush();

    expect(heard.changes()).toBe(1);
    expect(heard.signOuts()).toBe(1);
    otherTab.close();
  });

  it("Sign out в этой вкладке: слушатель этого пользователя слышит signed-out", async () => {
    const heard = listen();
    const other = listen(OTHER_USER_ID);

    expect(await deleteLocalCopiesOfUser(USER_ID)).toBe(true);
    expect(heard.signOuts()).toBe(1);
    expect(other.signOuts()).toBe(0);
    heard.stop();
    other.stop();
  });
});
