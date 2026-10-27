import { act, render, screen, waitFor } from "@testing-library/react";
import { IDBFactory, IDBObjectStore } from "fake-indexeddb";
import { type FC, StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Awareness } from "y-protocols/awareness";
import * as Y from "yjs";
import { type CollaborationConnection } from "../../helpers/create-collaboration-connection.helper";
import { reloadPage } from "../../helpers/reload-page.helper";
import {
  type CollaborationConnectionState,
  type CollaborationFinalStatus,
} from "../../types/types";
import { SaveStatus } from "../save-status/save-status";
import {
  DocumentSaveProvider,
  useDocumentSave,
} from "./document-save-provider";
import {
  appendLocalUpdates,
  createLocalCopy,
  type LocalCopy,
  type LocalCopyKey,
  readLocalCopies,
} from "~/libs/packages/local-copies/local-copies";

// Присутствие страницы (тикет collaboration/04) и локальная копия
// неподтверждённых правок (ADR-0014, тикет offline-resilience/01).

// Один router на все рендеры, как у Next: эффект соединения зависит от него.
const router = vi.hoisted(() => ({ refresh: (): void => undefined }));

vi.mock("next/navigation", () => ({
  useRouter: vi.fn(() => router),
}));

vi.mock("~/packages/documents/documents", () => ({
  documentCreateAction: vi.fn(() => new Promise(() => undefined)),
  collaborationTicketAction: vi.fn(),
  collaborationTicketAfterLeavingAction: vi.fn(),
}));

vi.mock("../../helpers/reload-page.helper", () => ({ reloadPage: vi.fn() }));

// Что сделать сразу после следующего чтения копий: живая вторая вкладка
// пишет в свою запись между чтением и перехватом.
const readHook = vi.hoisted(() => ({
  next: null as (() => Promise<void>) | null,
}));

vi.mock("~/libs/packages/local-copies/local-copies", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("~/libs/packages/local-copies/local-copies")
    >();

  return {
    ...actual,
    readLocalCopies: async (
      query: Parameters<typeof actual.readLocalCopies>[0],
    ): Promise<LocalCopy[]> => {
      const copies = await actual.readLocalCopies(query);
      const hook = readHook.next;

      readHook.next = null;
      await hook?.();

      return copies;
    },
  };
});

const afterNextRead = (hook: () => Promise<void>): void => {
  readHook.next = hook;
};

// Соединение с комнатой проверяется в своём тесте
// (create-collaboration-connection.helper.test.ts); здесь — подделка с тем
// же учётом правок: всё, что применено не комнатой, — своя правка
// (`made`), ack подтверждает всё сделанное, статус — как у настоящего.
type FakeConnection = Omit<CollaborationConnection, "provider"> & {
  options: Parameters<
    typeof import("../../helpers/create-collaboration-connection.helper").createCollaborationConnection
  >[0];
  // Что было на момент создания соединения.
  madeAtCreation: number;
  textAtCreation: string;
  knownClientIdsAtCreation: number[];
  sync: (room: Y.Doc) => void;
  relay: (update: Uint8Array) => void;
  ack: () => void;
};

const fake = vi.hoisted(() => ({
  connections: [] as unknown[],
  ROOM: Symbol("room"),
}));

vi.mock("../../helpers/create-collaboration-connection.helper", async () => {
  const { Awareness: PageAwareness } = await import("y-protocols/awareness");
  const yjs = await import("yjs");

  return {
    createPendingChanges: () => ({ made: 0, confirmed: 0 }),
    createCollaborationConnection: vi.fn(
      (options: FakeConnection["options"]): FakeConnection => {
        const { pendingChanges, document } = options;
        let isSynced = false;
        let finalStatus: CollaborationFinalStatus | null = null;
        const getState = (): CollaborationConnectionState => {
          const hasUnconfirmedChanges =
            options.access !== "viewer" &&
            pendingChanges.made > pendingChanges.confirmed;

          return {
            status:
              finalStatus ??
              (isSynced
                ? hasUnconfirmedChanges
                  ? "saving"
                  : "saved"
                : "connecting"),
            isSynced,
            hasUnconfirmedChanges,
            hasChanged: false,
          };
        };
        const emit = (): void => {
          options.onStateChange(getState());
        };
        const onUpdate = (_update: Uint8Array, origin: unknown): void => {
          if (origin !== fake.ROOM) {
            pendingChanges.made += 1;
          }

          emit();
        };

        document.on("update", onUpdate);

        const connection: FakeConnection = {
          options,
          madeAtCreation: pendingChanges.made,
          textAtCreation: document.getText("t").toString(),
          knownClientIdsAtCreation: [...options.knownClientIds],
          awareness: options.awareness ?? new PageAwareness(document),
          connect: vi.fn(emit),
          sync: (room): void => {
            yjs.applyUpdate(document, yjs.encodeStateAsUpdate(room), fake.ROOM);
            isSynced = true;
            emit();
          },
          relay: (update): void => {
            yjs.applyUpdate(document, update, fake.ROOM);
          },
          ack: (): void => {
            pendingChanges.confirmed = pendingChanges.made;
            emit();
          },
          fail: vi.fn((status: CollaborationFinalStatus) => {
            finalStatus = status;
            emit();
          }),
          destroy: vi.fn(() => {
            document.off("update", onUpdate);
          }),
        };

        fake.connections.push(connection);

        return connection;
      },
    ),
  };
});

const USER = { id: "user-id", name: "Ada Lovelace" };
const DOCUMENT = { id: "0b8f2c1e-5d4a-4f3b-9c2d-1e0f9a8b7c6d", version: 1 };
const DOCUMENT_KEY = `document:${DOCUMENT.id}` as const;

// y-protocols' Awareness checks its states every outdatedTimeout / 10.
const AWARENESS_CHECK_INTERVAL = 3000;

const seen: (Awareness | null)[] = [];
const pages: ReturnType<typeof useDocumentSave>[] = [];

const Probe: FC = () => {
  const save = useDocumentSave();

  seen.push(save.presence?.awareness ?? null);
  pages.push(save);

  return null;
};

const getConnections = (): FakeConnection[] => {
  return fake.connections as FakeConnection[];
};

const getLastConnection = (): FakeConnection => {
  const connection = getConnections().at(-1);

  if (connection === undefined) {
    throw new Error("Соединения нет");
  }

  return connection;
};

const readCopies = (): Promise<LocalCopy[]> => {
  return readLocalCopies({ userId: USER.id, documentKey: DOCUMENT_KEY });
};

const getCopyText = (copy: LocalCopy | undefined): string => {
  const doc = new Y.Doc();

  if (copy !== undefined) {
    Y.applyUpdate(doc, Y.mergeUpdates([copy.base, ...copy.updates]));
  }

  return doc.getText("t").toString();
};

// Комната с текстом «Hello».
const createRoom = (): Y.Doc => {
  const room = new Y.Doc();

  room.getText("t").insert(0, "Hello");

  return room;
};

// Запись прошлой страницы: всё, что она видела, — комнату и свою правку.
const seedCopy = async (
  pageId: string,
  room: Y.Doc,
  typed: string,
): Promise<LocalCopyKey> => {
  const previous = new Y.Doc();

  Y.applyUpdate(previous, Y.encodeStateAsUpdate(room));
  previous.getText("t").insert(previous.getText("t").length, typed);

  const key = { userId: USER.id, documentKey: DOCUMENT_KEY, pageId };

  await createLocalCopy({
    ...key,
    base: Y.encodeStateAsUpdate(previous),
    knownClientIds: [room.clientID, previous.clientID],
    schemaVersion: (await import("@shared/index")).getDocumentSchemaVersion(),
  });

  return key;
};

const renderPage = (
  access: "editor" | "owner" | "viewer" = "editor",
): ReturnType<typeof render> => {
  return render(
    <DocumentSaveProvider document={DOCUMENT} access={access} user={USER}>
      <Probe />
      <SaveStatus />
    </DocumentSaveProvider>,
  );
};

const getPage = (): ReturnType<typeof useDocumentSave> => {
  const page = pages.at(-1);

  if (page === undefined) {
    throw new Error("Страницы нет");
  }

  return page;
};

const typeInPage = (text: string): void => {
  act(() => {
    const yText = getPage().yDocument.getText("t");

    yText.insert(yText.length, text);
  });
};

// Правка другого клиента, которую комната рассылает.
const relayFromRoom = (room: Y.Doc, text: string): void => {
  const before = Y.encodeStateVector(room);

  room.getText("t").insert(room.getText("t").length, text);
  act(() => {
    getLastConnection().relay(Y.encodeStateAsUpdate(room, before));
  });
};

const dispatchBeforeUnload = (): boolean => {
  const event = new Event("beforeunload", { cancelable: true });

  window.dispatchEvent(event);

  return event.defaultPrevented;
};

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  // Страница прошлого теста, размонтированная после её afterEach, могла
  // открыть соединение sendAfterLeaving.
  fake.connections.length = 0;
});

afterEach(() => {
  seen.length = 0;
  pages.length = 0;
  vi.restoreAllMocks();
  vi.mocked(reloadPage).mockClear();
});

describe("DocumentSaveProvider: присутствие", () => {
  it("в StrictMode создаётся одно Awareness: лишнего таймера проверки нет", () => {
    const setInterval = vi.spyOn(globalThis, "setInterval");
    const { unmount } = render(
      <StrictMode>
        <DocumentSaveProvider document={null} access="owner" user={USER}>
          <Probe />
        </DocumentSaveProvider>
      </StrictMode>,
    );
    const checks = setInterval.mock.calls.filter(
      ([, delay]) => delay === AWARENESS_CHECK_INTERVAL,
    );

    expect(checks).toHaveLength(1);
    expect(new Set(seen).size).toBe(1);
    unmount();
  });

  it("уходит со страницей: после размонтирования Awareness уничтожено", async () => {
    const { unmount } = render(
      <DocumentSaveProvider document={null} access="owner" user={USER}>
        <Probe />
      </DocumentSaveProvider>,
    );
    const awareness = seen.at(-1);
    let isDestroyed = false;

    awareness?.on("destroy", () => {
      isDestroyed = true;
    });

    expect(awareness?.getLocalState()).not.toBeNull();

    unmount();
    await act(async () => {
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
    });

    expect(isDestroyed).toBe(true);
    expect(awareness?.getLocalState()).toBeNull();
  });
});

describe("DocumentSaveProvider: локальная копия", () => {
  it("правка editor'а без ack создаёт запись с base; обновление из комнаты дописывается; ack — запись удалена", async () => {
    const room = createRoom();

    renderPage();
    await waitFor(() => {
      expect(getConnections()).toHaveLength(1);
    });
    act(() => {
      getLastConnection().sync(room);
    });

    expect(await readCopies()).toEqual([]);

    typeInPage(" world");

    await waitFor(async () => {
      const [copy] = await readCopies();

      expect(copy?.updates).toEqual([]);
      expect(getCopyText(copy)).toBe("Hello world");
    });

    relayFromRoom(room, "!");

    await waitFor(async () => {
      const [copy, ...rest] = await readCopies();

      expect(rest).toHaveLength(0);
      expect(copy?.updates).toHaveLength(1);
      // Порядок одновременных вставок решает Yjs; копия — тот же Y.Doc.
      expect(getCopyText(copy)).toBe(
        getPage().yDocument.getText("t").toString(),
      );
      expect(getCopyText(copy)).toContain("!");
    });

    act(() => {
      getLastConnection().ack();
    });

    await waitFor(async () => {
      expect(await readCopies()).toEqual([]);
    });
  });

  it("документ без неподтверждённых правок записи не имеет: обновления комнаты не пишутся", async () => {
    const room = createRoom();

    renderPage();
    await waitFor(() => {
      expect(getConnections()).toHaveLength(1);
    });
    act(() => {
      getLastConnection().sync(room);
    });
    relayFromRoom(room, "!");
    await act(async () => {
      await new Promise((resolve) => {
        setTimeout(resolve, 20);
      });
    });

    expect(await readCopies()).toEqual([]);
  });

  it("viewer: ни записи, ни чтения", async () => {
    const room = createRoom();
    const seeded = await seedCopy("previous-page", room, " world");
    const [before] = await readCopies();

    renderPage("viewer");

    // Ни чтения: соединение создано сразу, Y.Doc пуст, правок нет.
    expect(getConnections()).toHaveLength(1);
    expect(getLastConnection().textAtCreation).toBe("");
    expect(getLastConnection().madeAtCreation).toBe(0);

    act(() => {
      getLastConnection().sync(room);
    });
    relayFromRoom(room, "!");
    await act(async () => {
      await new Promise((resolve) => {
        setTimeout(resolve, 20);
      });
    });

    const copies = await readCopies();

    expect(copies.map(({ pageId }) => pageId)).toEqual([seeded.pageId]);
    expect(copies[0]?.revision).toBe(before?.revision);
    expect(getPage().yDocument.getText("t").toString()).toBe("Hello!");
  });

  it("копия прошлой страницы применяется до создания соединения: made больше на один, не на два; Saving…, пока нет ack", async () => {
    const room = createRoom();
    const seeded = await seedCopy("previous-page", room, " world");

    renderPage();
    await waitFor(() => {
      expect(getConnections()).toHaveLength(1);
    });

    const connection = getLastConnection();

    expect(connection.textAtCreation).toBe("Hello world");
    expect(connection.madeAtCreation).toBe(1);

    act(() => {
      connection.sync(room);
    });

    expect(connection.options.pendingChanges.made).toBe(1);
    expect(screen.getByText("Saving…")).toBeInTheDocument();
    expect(screen.queryByText("Saved")).toBeNull();

    // Запись страницы перехватила прочитанную и не получила её обновлений
    // второй раз: применённое с LOCAL_COPY_ORIGIN не дописывается.
    await waitFor(async () => {
      const copies = await readCopies();

      expect(copies).toHaveLength(1);
      expect(copies[0]?.pageId).not.toBe(seeded.pageId);
      expect(copies[0]?.updates).toEqual([]);
      expect(getCopyText(copies[0])).toBe("Hello world");
    });

    act(() => {
      connection.ack();
    });

    expect(screen.getByText("Saved")).toBeInTheDocument();
    await waitFor(async () => {
      expect(await readCopies()).toEqual([]);
    });
  });

  it("knownClientIds из копии доходят до соединения", async () => {
    const room = createRoom();

    await seedCopy("previous-page", room, " world");

    const [copy] = await readCopies();

    renderPage();
    await waitFor(() => {
      expect(getConnections()).toHaveLength(1);
    });

    expect(getLastConnection().knownClientIdsAtCreation).toEqual(
      expect.arrayContaining(copy?.knownClientIds ?? [-1]),
    );
  });

  it("две страницы одного документа пишут две записи; третья сливает обе и удаляет только неизменённую", async () => {
    const room = createRoom();
    const first = renderPage();

    await waitFor(() => {
      expect(getConnections()).toHaveLength(1);
    });

    const firstConnection = getLastConnection();
    const firstPage = getPage();

    act(() => {
      firstConnection.sync(room);
    });

    const second = renderPage();

    await waitFor(() => {
      expect(getConnections()).toHaveLength(2);
    });

    const secondConnection = getLastConnection();
    const secondPage = getPage();

    act(() => {
      secondConnection.sync(room);
      firstPage.yDocument.getText("t").insert(5, " one");
      secondPage.yDocument.getText("t").insert(0, "Two ");
    });

    await waitFor(async () => {
      expect(await readCopies()).toHaveLength(2);
    });

    const before = await readCopies();
    const secondCopy = before.find((copy) =>
      getCopyText(copy).startsWith("Two"),
    );

    // Третья страница читает обе; вторая, живая, пишет после этого чтения.
    afterNextRead(async () => {
      act(() => {
        secondPage.yDocument.getText("t").insert(9, "!");
      });
      await waitFor(async () => {
        const changed = (await readCopies()).find(
          ({ pageId }) => pageId === secondCopy?.pageId,
        );

        expect(changed?.revision).not.toBe(secondCopy?.revision);
      });
    });

    renderPage();
    await waitFor(() => {
      expect(getConnections()).toHaveLength(3);
    });

    expect(getLastConnection().textAtCreation).toBe("Two Hello one");
    expect(getLastConnection().madeAtCreation).toBe(2);

    await waitFor(async () => {
      const after = await readCopies();
      const pageIds = after.map(({ pageId }) => pageId);

      expect(after).toHaveLength(2);
      // Первая не менялась после чтения — удалена; вторая осталась.
      expect(pageIds).toContain(secondCopy?.pageId);
      expect(
        before.every(
          ({ pageId }) =>
            pageId === secondCopy?.pageId || !pageIds.includes(pageId),
        ),
      ).toBe(true);
    });

    first.unmount();
    second.unmount();
  });

  it("beforeunload: при записанной копии не спрашивает", async () => {
    const room = createRoom();

    renderPage();
    await waitFor(() => {
      expect(getConnections()).toHaveLength(1);
    });
    act(() => {
      getLastConnection().sync(room);
    });
    typeInPage(" world");
    await waitFor(async () => {
      expect(await readCopies()).toHaveLength(1);
    });

    expect(dispatchBeforeUnload()).toBe(false);
  });

  it("beforeunload: при отказе записи (QuotaExceededError) спрашивает", async () => {
    const room = createRoom();

    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    renderPage();
    await waitFor(() => {
      expect(getConnections()).toHaveLength(1);
    });
    act(() => {
      getLastConnection().sync(room);
    });
    vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    typeInPage(" world");

    await waitFor(() => {
      expect(dispatchBeforeUnload()).toBe(true);
    });
  });

  it("IndexedDB нет: как раньше — соединение сразу, закрытие вкладки спрашивает", () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.stubGlobal("indexedDB", undefined);

    renderPage();

    expect(getConnections()).toHaveLength(1);

    act(() => {
      getLastConnection().sync(createRoom());
    });
    typeInPage(" world");

    expect(dispatchBeforeUnload()).toBe(true);
    vi.unstubAllGlobals();
  });

  it("конечный статус без копии — Reload", async () => {
    renderPage();
    await waitFor(() => {
      expect(getConnections()).toHaveLength(1);
    });
    act(() => {
      getLastConnection().sync(createRoom());
      getLastConnection().fail("invalid-change");
    });

    expect(screen.getByRole("button", { name: "Reload" })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Discard changes" }),
    ).toBeNull();
  });

  it("конечный статус при копии: Discard changes вместо Reload; удаляет свою и прочитанные записи, кроме изменённой второй вкладкой, и перезагружает", async () => {
    const room = createRoom();

    await seedCopy("previous-page", room, " world");

    const live = await seedCopy("live-page", room, " again");

    afterNextRead(async () => {
      await appendLocalUpdates({
        key: live,
        updates: [],
        knownClientIds: [1, 2, 3],
      });
    });
    renderPage();
    await waitFor(() => {
      expect(getConnections()).toHaveLength(1);
    });
    act(() => {
      getLastConnection().sync(room);
    });

    // Перехват: прочитанная неизменённая удалена, своя записана.
    await waitFor(async () => {
      const pageIds = (await readCopies()).map(({ pageId }) => pageId);

      expect(pageIds).toHaveLength(2);
      expect(pageIds).toContain(live.pageId);
      expect(pageIds).not.toContain("previous-page");
    });

    act(() => {
      getLastConnection().fail("invalid-change");
    });

    expect(screen.queryByRole("button", { name: "Reload" })).toBeNull();

    act(() => {
      screen.getByRole("button", { name: "Discard changes" }).click();
    });

    await waitFor(() => {
      expect(reloadPage).toHaveBeenCalledTimes(1);
    });

    const left = await readCopies();

    expect(left.map(({ pageId }) => pageId)).toEqual([live.pageId]);
    // Перезагрузка кнопкой не спрашивает.
    expect(dispatchBeforeUnload()).toBe(false);
  });
});
