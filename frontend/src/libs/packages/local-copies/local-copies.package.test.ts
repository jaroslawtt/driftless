// IDBKeyRange и прочие глобали IndexedDB; база — новая IDBFactory на тест.
import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import {
  createLocalCopy,
  readLocalCopies,
} from "./libs/packages/local-copy-store/local-copy-store";
import { type LocalCopyKey, type LocalCopyWriter } from "./libs/types/types";
import { createLocalCopyWriter } from "./local-copies.package";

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
