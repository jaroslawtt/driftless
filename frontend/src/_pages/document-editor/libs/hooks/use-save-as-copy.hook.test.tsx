import {
  COLLABORATION_FRAGMENT_NAME,
  documentContentToYXmlFragment,
  documentContentValidationSchema,
} from "@shared/index";
import { act, renderHook, waitFor } from "@testing-library/react";
// IDBKeyRange и прочие глобали IndexedDB; база — новая IDBFactory на тест.
import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { useSaveAsCopy } from "./use-save-as-copy.hook";
import { createLocalCopy } from "~/libs/packages/local-copies/libs/packages/local-copy-store/local-copy-store";
import {
  createLocalCopyWriter,
  type LocalCopy,
  type LocalCopyWriter,
  readLocalCopies,
} from "~/libs/packages/local-copies/local-copies";
import {
  type DocumentCreateActionResult,
  documentCreateAction,
} from "~/packages/documents/documents";

// «Save as a copy» (ADR-0014, решение 6; тикет offline-resilience/03 и
// исправления после ревью PR #81): уход со страницы, три исхода чтения
// записей, сроки, одно нажатие за раз.

const USER_ID = "user-id";
const DOCUMENT_KEY = "document:0b8f2c1e-5d4a-4f3b-9c2d-1e0f9a8b7c6d" as const;
const COPY_ID = "5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b";
const CREATED = {
  status: "success",
  data: {
    id: COPY_ID,
    version: 1,
    createdAt: "2026-10-29T00:00:00.000Z",
    updatedAt: "2026-10-29T00:00:00.000Z",
  },
  created: true,
} as const satisfies DocumentCreateActionResult;

const router = vi.hoisted(() => ({ push: vi.fn<(href: string) => void>() }));

vi.mock("next/navigation", () => ({
  useRouter: vi.fn(() => router),
}));

vi.mock("~/packages/documents/documents", () => ({
  documentCreateAction: vi.fn(),
}));

const seed = async (pageId: string): Promise<void> => {
  const doc = new Y.Doc();

  documentContentToYXmlFragment(
    documentContentValidationSchema.parse({
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: pageId }] },
      ],
    }),
    doc.getXmlFragment(COLLABORATION_FRAGMENT_NAME),
  );
  await createLocalCopy({
    userId: USER_ID,
    documentKey: DOCUMENT_KEY,
    pageId,
    base: Y.encodeStateAsUpdate(doc),
    knownClientIds: [doc.clientID],
    schemaVersion: "v1",
  });
};

const read = (): Promise<LocalCopy[]> => {
  return readLocalCopies({ userId: USER_ID, documentKey: DOCUMENT_KEY });
};

const readPages = async (): Promise<string[]> => {
  return (await read()).map(({ pageId }) => pageId).sort();
};

// Писатель, который держит прочитанные записи, как страница viewer'а.
const createHoldingWriter = async (): Promise<LocalCopyWriter> => {
  const writer = createLocalCopyWriter({
    key: { userId: USER_ID, documentKey: DOCUMENT_KEY, pageId: "page" },
    document: new Y.Doc(),
    knownClientIds: new Set(),
    schemaVersion: "v1",
    onStateChange: () => undefined,
  });

  writer.keep(await read());

  return writer;
};

const renderSave = (
  writer: LocalCopyWriter,
): ReturnType<typeof renderHook<ReturnType<typeof useSaveAsCopy>, unknown>> => {
  return renderHook(() =>
    useSaveAsCopy({ userId: USER_ID, getWriter: () => writer }),
  );
};

// Поддельный писатель: collect и discard отвечают, как скажет тест.
const createFakeWriter = (
  overrides: Partial<LocalCopyWriter>,
): LocalCopyWriter => {
  const noop = (): void => undefined;

  return {
    adopt: noop,
    save: noop,
    createNow: noop,
    setDraft: () => Promise.resolve(),
    moveTo: noop,
    keep: noop,
    collect: () => Promise.resolve({ status: "none" }),
    remove: noop,
    discard: () => Promise.resolve(),
    close: noop,
    hasCopy: () => true,
    isWritten: () => true,
    attach: noop,
    detach: noop,
    ...overrides,
  };
};

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});

afterEach(() => {
  vi.useRealTimers();
  vi.mocked(documentCreateAction).mockReset();
  router.push.mockReset();
});

describe("useSaveAsCopy", () => {
  it("ушли со страницы, пока копия создаётся: записи удалены, router.push не вызван", async () => {
    await seed("held");

    let answer: (result: DocumentCreateActionResult) => void = () => undefined;

    vi.mocked(documentCreateAction).mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );

    const { result, unmount } = renderSave(await createHoldingWriter());

    act(() => {
      result.current.saveAsCopy();
    });
    await waitFor(() => {
      expect(documentCreateAction).toHaveBeenCalledTimes(1);
    });

    unmount();
    answer(CREATED);

    await waitFor(async () => {
      expect(await readPages()).toEqual([]);
    });
    expect(router.push).not.toHaveBeenCalled();
  });

  it("два вызова в одном act — один запрос", async () => {
    await seed("held");
    vi.mocked(documentCreateAction).mockReturnValue(new Promise(() => {}));

    const { result } = renderSave(await createHoldingWriter());

    act(() => {
      result.current.saveAsCopy();
      result.current.saveAsCopy();
    });
    await waitFor(() => {
      expect(documentCreateAction).toHaveBeenCalledTimes(1);
    });
    await act(async () => {
      await new Promise((resolve) => {
        setTimeout(resolve, 20);
      });
    });

    expect(documentCreateAction).toHaveBeenCalledTimes(1);
  });

  it("запись, удержанная после сбора копии, после успеха остаётся", async () => {
    await seed("copied");

    let answer: (result: DocumentCreateActionResult) => void = () => undefined;

    vi.mocked(documentCreateAction).mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );

    const writer = await createHoldingWriter();
    const { result } = renderSave(writer);

    act(() => {
      result.current.saveAsCopy();
    });
    await waitFor(() => {
      expect(documentCreateAction).toHaveBeenCalledTimes(1);
    });

    await seed("later");
    writer.keep((await read()).filter(({ pageId }) => pageId === "later"));
    answer(CREATED);

    await waitFor(() => {
      expect(router.push).toHaveBeenCalledWith(`/documents/${COPY_ID}`);
    });
    await waitFor(async () => {
      expect(await readPages()).toEqual(["later"]);
    });
  });

  it("записей нет (их забрала другая вкладка) — idle, запроса нет", async () => {
    const { result } = renderSave(createFakeWriter({}));

    act(() => {
      result.current.saveAsCopy();
    });

    await waitFor(() => {
      expect(result.current.copyStatus).toBe("idle");
    });
    expect(documentCreateAction).not.toHaveBeenCalled();
  });

  it("хранилище не ответило — error (повтор), а не refused; discard не вызван", async () => {
    const discard = vi.fn(() => Promise.resolve());
    const { result } = renderSave(
      createFakeWriter({
        collect: () => Promise.resolve({ status: "unavailable" }),
        discard,
      }),
    );

    act(() => {
      result.current.saveAsCopy();
    });

    await waitFor(() => {
      expect(result.current.copyStatus).toBe("error");
    });
    expect(documentCreateAction).not.toHaveBeenCalled();
    expect(discard).not.toHaveBeenCalled();
  });

  it("копия не проходит проверку — refused", async () => {
    const doc = new Y.Doc();

    doc
      .getXmlFragment(COLLABORATION_FRAGMENT_NAME)
      .insert(0, [new Y.XmlElement("unknownBlock")]);

    const copy = {
      userId: USER_ID,
      documentKey: DOCUMENT_KEY,
      pageId: "broken",
      base: Y.encodeStateAsUpdate(doc),
      updates: [],
      knownClientIds: [],
      revision: 1,
      schemaVersion: "v1",
      updatedAt: 0,
    } satisfies LocalCopy;
    const { result } = renderSave(
      createFakeWriter({
        collect: () => Promise.resolve({ status: "found", copies: [copy] }),
      }),
    );

    act(() => {
      result.current.saveAsCopy();
    });

    await waitFor(() => {
      expect(result.current.copyStatus).toBe("refused");
    });
    expect(documentCreateAction).not.toHaveBeenCalled();
  });

  it("чтение записей зависло — через LOCAL_COPIES_READ_TIMEOUT error, кнопка снова работает", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

    const collect = vi.fn(() => new Promise<never>(() => {}));
    const { result } = renderSave(createFakeWriter({ collect }));

    act(() => {
      result.current.saveAsCopy();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1499);
    });

    expect(result.current.copyStatus).toBe("saving");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });

    expect(result.current.copyStatus).toBe("error");

    act(() => {
      result.current.saveAsCopy();
    });

    expect(collect).toHaveBeenCalledTimes(2);
  });

  it("создано, а удаление записей зависло — копия открывается сразу", async () => {
    await seed("held");
    vi.mocked(documentCreateAction).mockResolvedValueOnce(CREATED);

    const writer = await createHoldingWriter();
    const { result } = renderSave({
      ...writer,
      discard: () => new Promise<never>(() => {}),
    });

    act(() => {
      result.current.saveAsCopy();
    });

    await waitFor(() => {
      expect(router.push).toHaveBeenCalledWith(`/documents/${COPY_ID}`);
    });
  });
});
