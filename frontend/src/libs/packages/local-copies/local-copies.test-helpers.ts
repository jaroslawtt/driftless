// IDBKeyRange и прочие глобали IndexedDB; база — новая IDBFactory на тест.
import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, vi } from "vitest";
import * as Y from "yjs";
import { readLocalCopies } from "./libs/packages/local-copy-store/local-copy-store";
import { type LocalCopyKey, type LocalCopyWriter } from "./libs/types/types";
import { createLocalCopyWriter } from "./local-copies.package";

// Общее для тестов записи страницы, «Save as a copy», Sign out и пометки
// на экране Documents: пользователь, документ, писатели и их очистка.
// Поддельные только setTimeout/clearTimeout: fake-indexeddb планирует свою
// работу через setImmediate, и она идёт сама.

export const USER_ID = "user-a";
export const DOCUMENT_KEY = "document:0b8f2c1e-5d4a-4f3b-9c2d-1e0f9a8b7c6d";
export const CREATE_DELAY = 1000;

export const getKey = (pageId: string): LocalCopyKey => ({
  userId: USER_ID,
  documentKey: DOCUMENT_KEY,
  pageId,
});

export const read = (): ReturnType<typeof readLocalCopies> => {
  return readLocalCopies({ userId: USER_ID, documentKey: DOCUMENT_KEY });
};

export const readPages = async (): Promise<string[]> => {
  return (await read()).map(({ pageId }) => pageId).sort();
};

// Очередь записи пуста, и всё поставленное в IndexedDB закоммичено.
export const flush = async (): Promise<void> => {
  for (let index = 0; index < 20; index += 1) {
    await new Promise<void>((resolve) => {
      setImmediate(resolve);
    });
  }
};

export const writers: LocalCopyWriter[] = [];

export const createWriter = (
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
export const createWritten = async (): Promise<LocalCopyWriter> => {
  const document = new Y.Doc();

  document.getText("t").insert(0, "a");

  const writer = createWriter("page-1", document);

  writer.save(null);
  writer.createNow();
  await flush();

  return writer;
};

// Своя IDBFactory и поддельные таймеры на тест; писатели, созданные
// createWriter, отключаются после него.
export const setUpWriterTestEnvironment = (): void => {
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
};
