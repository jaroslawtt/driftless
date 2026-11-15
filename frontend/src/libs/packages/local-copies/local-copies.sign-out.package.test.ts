import { IDBDatabase, IDBObjectStore } from "fake-indexeddb";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { announceLocalCopiesChanged } from "./libs/packages/local-copy-notice/local-copy-notice";
import { createLocalCopy } from "./libs/packages/local-copy-store/local-copy-store";
import { type LocalCopyKey, type LocalCopyWriter } from "./libs/types/types";
import {
  countLocalCopiesOfUser,
  createLocalCopyWriter,
  deleteLastUser,
  deleteLocalCopiesOfUser,
  readLastUser,
  refreshLastUser,
  writeLastUser,
} from "./local-copies.package";
import {
  CREATE_DELAY,
  createWritten,
  DOCUMENT_KEY,
  getKey,
  read,
  USER_ID,
  writers,
  setUpWriterTestEnvironment,
} from "./local-copies.test-helpers";

setUpWriterTestEnvironment();

// Каналы «другой вкладки» закрываются после теста, даже если он упал.
const openTabs: BroadcastChannel[] = [];

const openOtherTab = (): BroadcastChannel => {
  const tab = new BroadcastChannel("driftless-local-copies");

  openTabs.push(tab);

  return tab;
};

afterEach(() => {
  for (const tab of openTabs.splice(0)) {
    tab.close();
  }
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

  it("records tagged with a generation (ADR-0017) are counted and deleted like any other: Sign out wipes a copy of an earlier generation too, another user's stays", async () => {
    const GENERATION = "11111111-2222-4333-8444-555555555555";
    const OTHER_GENERATION = "99999999-8888-4777-8666-555555555555";
    const seedTagged = (
      userId: string,
      pageId: string,
      generation: string,
    ): Promise<boolean> => {
      return createLocalCopy({
        userId,
        documentKey: DOCUMENT_KEY,
        pageId,
        base: new Uint8Array([0, 0]),
        knownClientIds: [7],
        schemaVersion: "v1",
        generation,
      });
    };

    await seedTagged(USER_ID, "page-now", GENERATION);
    await seedTagged(USER_ID, "page-before-restore", OTHER_GENERATION);
    await seedTagged(OTHER_USER_ID, "page-other", GENERATION);

    expect(await countLocalCopiesOfUser(USER_ID)).toBe(1);
    expect(await deleteLocalCopiesOfUser(USER_ID)).toBe(true);
    expect(getUserIds(await readRaw("copies"))).toEqual([OTHER_USER_ID]);
    expect(getUserIds(await readRaw("updates"))).toEqual([OTHER_USER_ID]);
    expect(await countLocalCopiesOfUser(USER_ID)).toBe(0);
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
    const otherTab = openOtherTab();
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

    expect(writer.hasCopy()).toBe(false);

    // Удаление записи страницей после signed-out ничего не сообщает
    // (экран Documents уже снял пометки сам). collect() ждёт очередь
    // писателя, то есть это удаление; сообщение-маркер идёт по тому же
    // каналу позже любого лишнего `changed`, так что список до него
    // полон.
    await writer.collect();
    announceLocalCopiesChanged(OTHER_USER_ID);
    await vi.waitFor(() => {
      expect(heard).toContainEqual({ type: "changed", userId: OTHER_USER_ID });
    });

    expect(heard).toEqual([
      { type: "changed", userId: USER_ID },
      { type: "signed-out", userId: USER_ID },
      { type: "changed", userId: OTHER_USER_ID },
    ]);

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
