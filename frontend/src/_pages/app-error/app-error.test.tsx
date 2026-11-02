import { act, fireEvent, render, screen } from "@testing-library/react";
// IDBKeyRange и прочие глобали IndexedDB; база — новая IDBFactory на тест.
import "fake-indexeddb/auto";
import { IDBDatabase, IDBFactory } from "fake-indexeddb";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppErrorPage } from "./app-error";
import { createLocalCopy } from "~/libs/packages/local-copies/libs/packages/local-copy-store/local-copy-store";
import {
  countLocalCopiesOfUser,
  readLastUser,
  writeLastUser,
} from "~/libs/packages/local-copies/local-copies";
import { userSessionAction, userSignOutAction } from "~/packages/users/users";

// Действие выхода ходит в backend и ставит cookie — здесь проверяется только,
// что страница ошибки его предлагает. Проверка сессии по умолчанию
// unavailable: страница ошибки обычно там, где backend лежит.
vi.mock("~/packages/users/users", () => ({
  userSignOutAction: vi.fn(() => Promise.resolve()),
  userSessionAction: vi.fn(() =>
    Promise.resolve({ status: "unavailable" as const }),
  ),
}));

vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});

afterEach(() => {
  vi.mocked(userSignOutAction).mockClear();
  vi.mocked(toast.error).mockClear();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("AppErrorPage", () => {
  it("предлагает повторить: повтор заново запрашивает сегмент", () => {
    const retry = vi.fn();

    render(<AppErrorPage error={new Error("boom")} unstable_retry={retry} />);

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));

    expect(retry).toHaveBeenCalledOnce();
  });

  it("предлагает выйти: форма отправляет userSignOutAction", async () => {
    render(<AppErrorPage error={new Error("boom")} unstable_retry={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));

    await vi.waitFor(() => {
      expect(userSignOutAction).toHaveBeenCalledOnce();
    });
  });

  it("не показывает текст ошибки пользователю", () => {
    render(
      <AppErrorPage
        error={new Error("secret backend detail")}
        unstable_retry={vi.fn()}
      />,
    );

    expect(screen.queryByText(/secret backend detail/)).toBeNull();
    expect(
      screen.getByRole("heading", { level: 1, name: "Something went wrong" }),
    ).toBeVisible();
  });
});

// Sign out на странице ошибки стирает копии последнего вошедшего
// пользователя из store meta (тикет offline-resilience/04, ADR-0014,
// решение 7). Без JavaScript форма уходит до hydration, и ничего не
// стирается — это проверяется в браузере, не здесь.
describe("AppErrorPage: Sign out и локальные копии", () => {
  const seed = (userId: string, pageId: string): Promise<boolean> => {
    return createLocalCopy({
      userId,
      documentKey: "document:0b8f2c1e-5d4a-4f3b-9c2d-1e0f9a8b7c6d",
      pageId,
      base: new Uint8Array([0, 0]),
      knownClientIds: [7],
      schemaVersion: "v1",
    });
  };

  it("meta с копиями — диалог называет email; «Sign out anyway» стирает копии этого userId и отправляет форму", async () => {
    await writeLastUser({ userId: "user-a", email: "ada@example.com" });
    await seed("user-a", "page-1");
    await seed("user-b", "page-2");

    render(<AppErrorPage error={new Error("boom")} unstable_retry={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));

    expect(
      await screen.findByRole("alertdialog", {
        name: "Sign out and delete unsaved changes?",
      }),
    ).toHaveTextContent(
      "Unsaved changes of ada@example.com in 1 document will be deleted from this browser.",
    );
    expect(userSignOutAction).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Sign out anyway" }));

    await vi.waitFor(() => {
      expect(userSignOutAction).toHaveBeenCalledOnce();
    });
    expect(await countLocalCopiesOfUser("user-a")).toBe(0);
    expect(await countLocalCopiesOfUser("user-b")).toBe(1);
  });

  // Ревью безопасности PR #84: сессия жива (backend отвечает) и принадлежит
  // не тому, кого называет meta, — стираются копии пользователя сессии.
  it("сессия известна и это не пользователь meta — стёрты копии пользователя сессии, диалог называет его email", async () => {
    await writeLastUser({ userId: "user-a", email: "ada@example.com" });
    await seed("user-a", "page-1");
    await seed("user-b", "page-2");
    vi.mocked(userSessionAction).mockResolvedValueOnce({
      status: "success",
      userId: "user-b",
      email: "grace@example.com",
    });

    render(<AppErrorPage error={new Error("boom")} unstable_retry={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));

    expect(
      await screen.findByRole("alertdialog", {
        name: "Sign out and delete unsaved changes?",
      }),
    ).toHaveTextContent(
      "Unsaved changes of grace@example.com in 1 document will be deleted from this browser.",
    );

    fireEvent.click(screen.getByRole("button", { name: "Sign out anyway" }));

    await vi.waitFor(() => {
      expect(userSignOutAction).toHaveBeenCalledOnce();
    });
    expect(await countLocalCopiesOfUser("user-b")).toBe(0);
    expect(await countLocalCopiesOfUser("user-a")).toBe(1);
    expect(await readLastUser()).toEqual({
      user: { userId: "user-a", email: "ada@example.com" },
    });
  });

  it("проверка сессии отклонена — запасной путь: meta, диалог с его email, форма уходит", async () => {
    await writeLastUser({ userId: "user-a", email: "ada@example.com" });
    await seed("user-a", "page-1");
    vi.mocked(userSessionAction).mockRejectedValueOnce(
      new TypeError("Failed to fetch"),
    );

    render(<AppErrorPage error={new Error("boom")} unstable_retry={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));

    expect(
      await screen.findByRole("alertdialog", {
        name: "Sign out and delete unsaved changes?",
      }),
    ).toHaveTextContent(
      "Unsaved changes of ada@example.com in 1 document will be deleted from this browser.",
    );

    fireEvent.click(screen.getByRole("button", { name: "Sign out anyway" }));

    await vi.waitFor(() => {
      expect(userSignOutAction).toHaveBeenCalledOnce();
    });
    expect(await countLocalCopiesOfUser("user-a")).toBe(0);
  });

  const NOT_CHECKED = [
    "Couldn't check this browser for unsent changes",
    expect.objectContaining({
      description: "Any that are here were not deleted.",
    }),
  ] as const;

  it("чтение meta упало — сообщение «Couldn't check…», форма уходит, копии на месте", async () => {
    await writeLastUser({ userId: "user-a", email: "ada@example.com" });
    await seed("user-a", "page-1");
    vi.spyOn(console, "warn").mockImplementation(() => undefined);

    // База уже открыта (и запомнена) записью выше: падает транзакция.
    const transaction = vi
      .spyOn(IDBDatabase.prototype, "transaction")
      .mockImplementation(() => {
        throw new DOMException("broken", "UnknownError");
      });

    render(<AppErrorPage error={new Error("boom")} unstable_retry={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));

    await vi.waitFor(() => {
      expect(userSignOutAction).toHaveBeenCalledOnce();
    });
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(toast.error).toHaveBeenCalledWith(...NOT_CHECKED);

    transaction.mockRestore();
    expect(await countLocalCopiesOfUser("user-a")).toBe(1);
  });

  it("чтение meta не отвечает — через 1.5 s сообщение «Couldn't check…», форма уходит", async () => {
    // Новая база, открытие которой никогда не ответит.
    const factory = new IDBFactory();

    globalThis.indexedDB = factory;
    vi.spyOn(factory, "open").mockImplementation(
      () => ({}) as IDBOpenDBRequest,
    );
    render(<AppErrorPage error={new Error("boom")} unstable_retry={vi.fn()} />);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1499);
    });

    expect(userSignOutAction).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    await vi.waitFor(() => {
      expect(userSignOutAction).toHaveBeenCalledOnce();
    });
    expect(toast.error).toHaveBeenCalledWith(...NOT_CHECKED);
  });

  it("пустой meta — форма уходит сразу, без диалога", async () => {
    await seed("user-a", "page-1");

    render(<AppErrorPage error={new Error("boom")} unstable_retry={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));

    await vi.waitFor(() => {
      expect(userSignOutAction).toHaveBeenCalledOnce();
    });
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(await countLocalCopiesOfUser("user-a")).toBe(1);
  });
});
