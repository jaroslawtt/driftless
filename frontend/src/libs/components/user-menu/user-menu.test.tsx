import { act, fireEvent, render, screen } from "@testing-library/react";
// IDBKeyRange и прочие глобали IndexedDB; база — новая IDBFactory на тест.
import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UserMenu } from "./user-menu";
import { createLocalCopy } from "~/libs/packages/local-copies/libs/packages/local-copy-store/local-copy-store";
import {
  countLocalCopiesOfUser,
  readLastUser,
  writeLastUser,
} from "~/libs/packages/local-copies/local-copies";

// Sign out в меню пользователя (тикет offline-resilience/04, ADR-0014,
// решение 7): перед отправкой формы — копии этого пользователя; есть —
// предупреждение, «Sign out anyway» стирает их и только потом отправляет
// форму.

vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

// Чтение и удаление, которые не отвечают: подменяются на тест.
// refreshes — обещания записи meta при монтировании, чтобы дождаться её
// исхода, а не тиков.
// session — что ответит проверка сессии (GET /auth/me на сервере):
// её пользователь, unavailable или "hang" (не отвечает).
const store = vi.hoisted(() => ({
  hangCount: false,
  hangDelete: false,
  failDelete: false,
  failLastUserDelete: false,
  refreshes: [] as Promise<boolean>[],
  session: "hang" as
    | "hang"
    | { status: "success"; userId: string; email: string }
    | { status: "unavailable" },
}));

vi.mock("~/libs/packages/local-copies/local-copies", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("~/libs/packages/local-copies/local-copies")
    >();

  return {
    ...actual,
    countLocalCopiesOfUser: (
      userId: string,
    ): ReturnType<typeof actual.countLocalCopiesOfUser> =>
      store.hangCount
        ? new Promise(() => undefined)
        : actual.countLocalCopiesOfUser(userId),
    deleteLocalCopiesOfUser: (
      userId: string,
    ): ReturnType<typeof actual.deleteLocalCopiesOfUser> =>
      store.hangDelete
        ? new Promise(() => undefined)
        : store.failDelete
          ? Promise.resolve(false)
          : actual.deleteLocalCopiesOfUser(userId),
    deleteLastUser: (
      userId: string,
    ): ReturnType<typeof actual.deleteLastUser> =>
      store.failLastUserDelete
        ? Promise.resolve(false)
        : actual.deleteLastUser(userId),
    refreshLastUser: (
      user: Parameters<typeof actual.refreshLastUser>[0],
    ): ReturnType<typeof actual.refreshLastUser> => {
      const refresh = actual.refreshLastUser(user);

      store.refreshes.push(refresh);

      return refresh;
    },
  };
});

const USER = {
  id: "user-a",
  fullName: "Ada Lovelace",
  email: "ada@example.com",
};
const OTHER_USER_ID = "user-b";
const DOCUMENT_KEY = "document:0b8f2c1e-5d4a-4f3b-9c2d-1e0f9a8b7c6d";
const DRAFT_KEY = "draft:5c3a7b9e-1d2f-4a6b-8c0d-2e4f6a8b0c1d";

const seed = (
  userId: string,
  pageId: string,
  documentKey: typeof DOCUMENT_KEY | typeof DRAFT_KEY = DOCUMENT_KEY,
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

const renderMenu = async (): Promise<
  ReturnType<typeof vi.fn<() => Promise<void>>>
> => {
  const signOutAction = vi.fn(() => Promise.resolve());

  render(
    <UserMenu
      userId={USER.id}
      fullName={USER.fullName}
      email={USER.email}
      signOutAction={signOutAction}
      sessionUserAction={sessionUserAction}
    />,
  );

  const trigger = screen.getByRole("button", { name: "Ada L." });

  act(() => {
    trigger.focus();
  });
  fireEvent.keyDown(trigger, { key: "Enter" });
  await screen.findByRole("menu");

  return signOutAction;
};

const sessionUserAction = vi.fn(
  (): Promise<
    | { status: "success"; userId: string; email: string }
    | { status: "unavailable" }
  > => {
    const { session } = store;

    return session === "hang"
      ? new Promise(() => undefined)
      : Promise.resolve(session);
  },
);

const getSignOut = (): HTMLElement => {
  return screen.getByRole("menuitem", { name: "Sign out" });
};

beforeEach(() => {
  // jsdom шлёт blur окну, когда фокус переходит с body на элемент (после
  // закрытия диалога фокус на миг на body), и Radix закрывает по нему меню;
  // браузер окну blur при этом не шлёт. Слушатель blur окна не ставится.
  const addEventListener = window.addEventListener.bind(window);

  vi.spyOn(window, "addEventListener").mockImplementation(
    (
      type: string,
      listener: EventListenerOrEventListenerObject,
      options?: AddEventListenerOptions | boolean,
    ) => {
      if (type !== "blur") {
        addEventListener(type, listener, options);
      }
    },
  );
  globalThis.indexedDB = new IDBFactory();
  store.hangCount = false;
  store.hangDelete = false;
  store.refreshes = [];
  store.failDelete = false;
  store.failLastUserDelete = false;
  store.session = { status: "success", userId: USER.id, email: USER.email };
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.mocked(toast.error).mockClear();
});

describe("UserMenu: Sign out и локальные копии", () => {
  it("пустая meta — пишет этого пользователя", async () => {
    await renderMenu();

    await vi.waitFor(async () => {
      expect(await readLastUser()).toEqual({
        user: { userId: USER.id, email: USER.email },
      });
    });
  });

  // Ревью PR #84: страница, нарисованная для прежнего пользователя (Back,
  // вкладка, открытая до входа другого), не затирает того, кто вошёл позже;
  // последнего пишет вход.
  it("meta называет другого пользователя — монтирование её не трогает", async () => {
    const other = { userId: OTHER_USER_ID, email: "grace@example.com" };

    await writeLastUser(other);
    await renderMenu();
    await vi.waitFor(() => {
      expect(store.refreshes).toHaveLength(1);
    });

    expect(await store.refreshes[0]).toBe(false);
    expect(await readLastUser()).toEqual({ user: other });
  });

  it("без копий — форма уходит сразу, диалога нет", async () => {
    await seed(OTHER_USER_ID, "page-1");

    const signOutAction = await renderMenu();

    fireEvent.click(getSignOut());

    await vi.waitFor(() => {
      expect(signOutAction).toHaveBeenCalledOnce();
    });
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(await countLocalCopiesOfUser(OTHER_USER_ID)).toBe(1);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("с копиями — диалог; Cancel: копии на месте, форма не отправлена, фокус на Sign out", async () => {
    await seed(USER.id, "page-1");
    await seed(USER.id, "page-2", DRAFT_KEY);

    const signOutAction = await renderMenu();

    fireEvent.click(getSignOut());

    const dialog = await screen.findByRole("alertdialog", {
      name: "Sign out and delete unsaved changes?",
    });

    expect(dialog).toHaveTextContent(
      "Changes in 2 documents haven't reached the server yet. Signing out deletes them from this browser.",
    );

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    await vi.waitFor(() => {
      expect(screen.queryByRole("alertdialog")).toBeNull();
    });
    await vi.waitFor(() => {
      expect(getSignOut()).toHaveFocus();
    });
    expect(signOutAction).not.toHaveBeenCalled();
    expect(await countLocalCopiesOfUser(USER.id)).toBe(2);
  });

  it("«Sign out anyway»: копии этого пользователя стёрты, другого — на месте, другие вкладки услышали, форма отправлена", async () => {
    await seed(USER.id, "page-1");
    await seed(OTHER_USER_ID, "page-2");

    const otherTab = new BroadcastChannel("driftless-local-copies");
    const heard: unknown[] = [];

    otherTab.onmessage = (event: MessageEvent<unknown>): void => {
      heard.push(event.data);
    };

    const signOutAction = await renderMenu();

    fireEvent.click(getSignOut());

    expect(
      await screen.findByRole("alertdialog", {
        name: "Sign out and delete unsaved changes?",
      }),
    ).toHaveTextContent("Changes in 1 document haven't reached the server");

    fireEvent.click(screen.getByRole("button", { name: "Sign out anyway" }));

    await vi.waitFor(() => {
      expect(signOutAction).toHaveBeenCalledOnce();
    });
    expect(await countLocalCopiesOfUser(USER.id)).toBe(0);
    expect(await countLocalCopiesOfUser(OTHER_USER_ID)).toBe(1);
    await vi.waitFor(() => {
      expect(heard).toEqual([{ type: "signed-out", userId: USER.id }]);
    });
    otherTab.close();
    expect(toast.error).not.toHaveBeenCalled();
  });

  // Ревью безопасности PR #84: вкладка рисует страницу X, а в браузере уже
  // вошёл Y (в другой вкладке). Sign out завершает сессию Y — и стирает
  // копии Y, а не X; диалог называет email Y.
  it("сессия другого пользователя, чем страница: стёрты копии пользователя сессии, копии пользователя страницы на месте; диалог называет его email", async () => {
    await seed(USER.id, "page-1");
    await seed(OTHER_USER_ID, "page-2");
    await seed(OTHER_USER_ID, "page-3", DRAFT_KEY);
    await writeLastUser({ userId: OTHER_USER_ID, email: "grace@example.com" });
    store.session = {
      status: "success",
      userId: OTHER_USER_ID,
      email: "grace@example.com",
    };

    const signOutAction = await renderMenu();

    fireEvent.click(getSignOut());

    expect(
      await screen.findByRole("alertdialog", {
        name: "Sign out and delete unsaved changes?",
      }),
    ).toHaveTextContent(
      "Unsaved changes of grace@example.com in 2 documents will be deleted from this browser.",
    );

    fireEvent.click(screen.getByRole("button", { name: "Sign out anyway" }));

    await vi.waitFor(() => {
      expect(signOutAction).toHaveBeenCalledOnce();
    });
    expect(await countLocalCopiesOfUser(OTHER_USER_ID)).toBe(0);
    expect(await countLocalCopiesOfUser(USER.id)).toBe(1);
    expect(await readLastUser()).toEqual({ user: null });
  });

  it("проверка сессии unavailable — копии пользователя страницы, диалог без email", async () => {
    await seed(USER.id, "page-1");
    await seed(OTHER_USER_ID, "page-2");
    store.session = { status: "unavailable" };

    const signOutAction = await renderMenu();

    fireEvent.click(getSignOut());

    expect(
      await screen.findByRole("alertdialog", {
        name: "Sign out and delete unsaved changes?",
      }),
    ).toHaveTextContent("Changes in 1 document haven't reached the server");

    fireEvent.click(screen.getByRole("button", { name: "Sign out anyway" }));

    await vi.waitFor(() => {
      expect(signOutAction).toHaveBeenCalledOnce();
    });
    expect(await countLocalCopiesOfUser(USER.id)).toBe(0);
    expect(await countLocalCopiesOfUser(OTHER_USER_ID)).toBe(1);
  });

  it("проверка сессии не отвечает — через 1.5 s запасной путь: пользователь страницы", async () => {
    await seed(USER.id, "page-1");
    store.session = "hang";

    const signOutAction = await renderMenu();

    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

    fireEvent.click(getSignOut());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1499);
    });

    expect(screen.queryByRole("alertdialog")).toBeNull();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    vi.useRealTimers();

    expect(
      await screen.findByRole("alertdialog", {
        name: "Sign out and delete unsaved changes?",
      }),
    ).toHaveTextContent("Changes in 1 document haven't reached the server");
    expect(signOutAction).not.toHaveBeenCalled();
  });

  it("копий нет, удаление записей не удалось — meta всё равно очищена, сообщения нет", async () => {
    await writeLastUser({ userId: USER.id, email: USER.email });
    store.failDelete = true;

    const signOutAction = await renderMenu();

    fireEvent.click(getSignOut());

    await vi.waitFor(() => {
      expect(signOutAction).toHaveBeenCalledOnce();
    });
    expect(await readLastUser()).toEqual({ user: null });
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("копий нет, не удалось ни удаление записей, ни meta — сообщение, как с копиями", async () => {
    await writeLastUser({ userId: USER.id, email: USER.email });
    store.failDelete = true;
    store.failLastUserDelete = true;

    const signOutAction = await renderMenu();

    fireEvent.click(getSignOut());

    await vi.waitFor(() => {
      expect(signOutAction).toHaveBeenCalledOnce();
    });
    expect(toast.error).toHaveBeenCalledWith(
      "Unsent changes couldn't be deleted from this browser",
      expect.objectContaining({
        description: "Sign in and sign out again to delete them.",
      }),
    );
  });

  it("IndexedDB недоступен — форма уходит сразу, без диалога и без сообщения", async () => {
    vi.stubGlobal("indexedDB", undefined);

    const signOutAction = await renderMenu();

    fireEvent.click(getSignOut());

    await vi.waitFor(() => {
      expect(signOutAction).toHaveBeenCalledOnce();
    });
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("чтение копий не отвечает — через 1.5 s форма уходит, сообщение: ничего не стёрто", async () => {
    await seed(USER.id, "page-1");
    store.hangCount = true;

    const signOutAction = await renderMenu();

    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

    fireEvent.click(getSignOut());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1499);
    });

    expect(signOutAction).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    await vi.waitFor(() => {
      expect(signOutAction).toHaveBeenCalledOnce();
    });
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(toast.error).toHaveBeenCalledWith(
      "Couldn't check this browser for unsent changes",
      expect.objectContaining({
        description: "Any that are here were not deleted.",
      }),
    );
    store.hangCount = false;
    expect(await countLocalCopiesOfUser(USER.id)).toBe(1);
  });

  it("удаление не отвечает — через 1.5 s форма всё равно уходит, сообщение: копии не стёрты", async () => {
    await seed(USER.id, "page-1");
    store.hangDelete = true;

    const signOutAction = await renderMenu();

    fireEvent.click(getSignOut());
    await screen.findByRole("alertdialog");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    fireEvent.click(screen.getByRole("button", { name: "Sign out anyway" }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });

    await vi.waitFor(() => {
      expect(signOutAction).toHaveBeenCalledOnce();
    });
    expect(toast.error).toHaveBeenCalledWith(
      "Unsent changes couldn't be deleted from this browser",
      expect.objectContaining({
        description: "Sign in and sign out again to delete them.",
      }),
    );
  });
});
