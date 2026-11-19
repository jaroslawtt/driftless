import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
// IDBKeyRange и прочие глобали IndexedDB; база — новая IDBFactory на тест.
import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SignInForm } from "../libs/components/components";
import { SignInPage } from "./sign-in";
import {
  readLastUser,
  writeLastUser,
} from "~/libs/packages/local-copies/local-copies";
import { getGoogleEnabled } from "~/packages/google-sign-in/api/api";
import { userSignInAction } from "~/packages/users/users";

// Форма после успешного входа уводит на главную через useRouter, а вне App
// Router он падает: роутер подменяется.
const replace = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: (): { replace: typeof replace } => ({ replace }),
}));

// Включённость Google спрашивает backend; тест решает за него.
vi.mock("~/packages/google-sign-in/api/api", () => ({
  getGoogleEnabled: vi.fn(),
}));

// Действие ходит в backend и ставит cookie — здесь проверяется только форма.
vi.mock("~/packages/users/users", () => ({ userSignInAction: vi.fn() }));

// Запись meta.lastUser, которую тест держит: "hold" — до release(),
// "hang" — не отвечает никогда.
const lastUserWrite = vi.hoisted(() => ({
  mode: "real" as "hang" | "hold" | "real",
  calls: 0,
  release: (): void => undefined,
}));

vi.mock("~/libs/packages/local-copies/local-copies", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("~/libs/packages/local-copies/local-copies")
    >();

  return {
    ...actual,
    writeLastUser: (
      user: Parameters<typeof actual.writeLastUser>[0],
    ): ReturnType<typeof actual.writeLastUser> => {
      lastUserWrite.calls += 1;

      if (lastUserWrite.mode === "hang") {
        return new Promise(() => undefined);
      }

      if (lastUserWrite.mode === "hold") {
        return new Promise((resolve) => {
          lastUserWrite.release = (): void => {
            void actual.writeLastUser(user).then(resolve);
          };
        });
      }

      return actual.writeLastUser(user);
    },
  };
});

// Страница — async server component: её результат рендерится как обычный
// элемент. searchParams — то, что Next отдаёт уже раскодированным.
const renderSignInPage = async (
  searchParams: Record<string, string | string[]> = {},
): Promise<void> => {
  render(await SignInPage({ searchParams: Promise.resolve(searchParams) }));
};

const submitSignIn = (): void => {
  fireEvent.input(screen.getByLabelText("Email"), {
    target: { value: "ada@example.com" },
  });
  fireEvent.input(screen.getByLabelText("Password"), {
    target: { value: "lovelace1" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
};

const signInSucceeds = (): void => {
  vi.mocked(userSignInAction).mockResolvedValue({
    status: "success",
    data: {
      message: "Signed in successfully",
      userId: "user-a",
      email: "ada@example.com",
    },
  });
};

beforeEach(() => {
  vi.mocked(getGoogleEnabled).mockResolvedValue(false);
  globalThis.indexedDB = new IDBFactory();
  lastUserWrite.mode = "real";
  lastUserWrite.calls = 0;
});

// Микрозадачи (ответ действия, проверка формы), пока условие не выполнится,
// не двигая поддельное время.
const flushUntil = async (check: () => boolean): Promise<void> => {
  for (let attempt = 0; attempt < 100 && !check(); attempt += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }

  expect(check()).toBe(true);
};

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

// Страница — только своё содержимое. Оболочку и правую полосу даёт групповой
// layout (ADR-0004), и проверяются они в auth-layout.test.tsx и в тестах самих
// полос: отрендерить страницу в одиночку и увидеть их больше нельзя.
describe("SignInPage", () => {
  it("after a password reset says the password changed; otherwise says nothing", async () => {
    await renderSignInPage({ status: "password-changed" });

    expect(screen.getByRole("status").textContent).toBe(
      "Password changed. Sign in with the new password.",
    );

    cleanup();
    await renderSignInPage({ status: "something-else" });

    expect(
      screen.queryByText("Password changed. Sign in with the new password."),
    ).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("after an account deletion says the account was deleted", async () => {
    await renderSignInPage({ status: "account-deleted" });

    expect(screen.getByRole("status").textContent).toBe(
      "Your account was deleted, with its documents and spaces.",
    );
  });

  it.each([
    [
      "google-failed",
      "Google sign-in didn't work. Try again, or sign in with your email.",
    ],
    ["google-cancelled", "Google sign-in was canceled."],
    [
      "google-unavailable",
      "Google sign-in isn't available right now. Sign in with your email.",
    ],
    [
      "google-email-unverified",
      "Google hasn't verified this email address, so it can't be used to sign in.",
    ],
    [
      "google-already-linked",
      "This account is already connected to a different Google account. Sign in with that one, or with your password.",
    ],
    [
      "google-identity-taken",
      "This Google account is connected to a different Driftless account. Sign in with that account instead.",
    ],
    [
      "google-link-expired",
      "That request expired. Start again with Continue with Google.",
    ],
  ])(
    "says what a Google sign-in that ended with %s means",
    async (status, text) => {
      await renderSignInPage({ status });

      expect(screen.getByRole("status").textContent).toBe(text);
    },
  );

  it("draws Continue with Google only when the backend has Google on, carrying next", async () => {
    await renderSignInPage({ next: "/documents/1" });

    expect(
      screen.queryByRole("link", { name: "Continue with Google" }),
    ).toBeNull();

    cleanup();
    vi.mocked(getGoogleEnabled).mockResolvedValue(true);
    await renderSignInPage({ next: "/documents/1" });

    expect(
      screen
        .getByRole("link", { name: "Continue with Google" })
        .getAttribute("href"),
    ).toBe("/api/auth/google/start?next=%2Fdocuments%2F1");

    cleanup();
    await renderSignInPage({ next: "//evil.example" });

    expect(
      screen
        .getByRole("link", { name: "Continue with Google" })
        .getAttribute("href"),
    ).toBe("/api/auth/google/start");
  });

  it("несёт заголовок и подзаголовок входа", async () => {
    await renderSignInPage();

    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "Sign in to your account",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Enter your email below to continue."),
    ).toBeVisible();
  });

  it("показывает форму входа", async () => {
    await renderSignInPage();

    expect(screen.getByLabelText("Email")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign in" })).toBeInTheDocument();
  });

  it("уводит на регистрацию", async () => {
    await renderSignInPage();

    expect(screen.getByRole("link", { name: "Sign up" })).toHaveAttribute(
      "href",
      "/sign-up",
    );
  });

  it("после успешного входа уводит на главную", async () => {
    signInSucceeds();
    await renderSignInPage();

    submitSignIn();

    await waitFor(() => {
      expect(replace).toHaveBeenCalledWith("/");
    });
  });

  // Последний вошедший пользователь (ADR-0014, решение 7; ревью PR #84):
  // его пишет вход, поверх прежнего, — страница ошибки называет того, кто
  // вошёл последним, а не того, чья страница смонтировалась позже.
  it("после входа meta.lastUser — вошедший, поверх прежнего пользователя", async () => {
    await writeLastUser({ userId: "user-b", email: "grace@example.com" });
    signInSucceeds();
    await renderSignInPage();

    submitSignIn();

    await waitFor(async () => {
      expect(await readLastUser()).toEqual({
        user: { userId: "user-a", email: "ada@example.com" },
      });
    });
  });

  // Ревью безопасности PR #84: переход ждёт записи meta, иначе страница
  // после входа могла бы прочитать прежнего пользователя.
  it("переход после входа ждёт записи meta.lastUser", async () => {
    lastUserWrite.mode = "hold";
    signInSucceeds();
    await renderSignInPage();

    submitSignIn();

    await waitFor(() => {
      expect(lastUserWrite.calls).toBe(1);
    });
    expect(replace).not.toHaveBeenCalled();

    lastUserWrite.release();

    await waitFor(() => {
      expect(replace).toHaveBeenCalledWith("/");
    });
    expect(await readLastUser()).toEqual({
      user: { userId: "user-a", email: "ada@example.com" },
    });
  });

  it("запись meta.lastUser не отвечает — переход через 1.5 s всё равно", async () => {
    lastUserWrite.mode = "hang";
    signInSucceeds();
    await renderSignInPage();

    // Только setTimeout и clearTimeout. Ни waitFor из testing-library (не
    // заканчивается под поддельным setTimeout), ни vi.waitFor (двигает
    // поддельное время) здесь не годятся: запись ждётся по микрозадачам.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    submitSignIn();

    await flushUntil(() => lastUserWrite.calls === 1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1499);
    });

    expect(replace).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    await vi.waitFor(() => {
      expect(replace).toHaveBeenCalledWith("/");
    });
  });

  it("при ошибке входа meta.lastUser не меняется", async () => {
    await writeLastUser({ userId: "user-b", email: "grace@example.com" });
    vi.mocked(userSignInAction).mockResolvedValue({
      status: "error",
      message: "Invalid email or password",
    });
    await renderSignInPage();

    submitSignIn();

    await waitFor(() => {
      expect(userSignInAction).toHaveBeenCalledOnce();
    });
    expect(await readLastUser()).toEqual({
      user: { userId: "user-b", email: "grace@example.com" },
    });
  });

  it("при ошибке входа остаётся на странице", async () => {
    vi.mocked(userSignInAction).mockResolvedValue({
      status: "error",
      message: "Invalid email or password",
    });
    await renderSignInPage();

    submitSignIn();

    await waitFor(() => {
      expect(userSignInAction).toHaveBeenCalledOnce();
    });
    expect(replace).not.toHaveBeenCalled();
  });

  // Возврат по next (ADR-0008, решение 2).
  it("после входа возвращает на next", async () => {
    signInSucceeds();
    await renderSignInPage({ next: "/share/abc" });

    submitSignIn();

    await waitFor(() => {
      expect(replace).toHaveBeenCalledWith("/share/abc");
    });
  });

  it("ссылка на регистрацию переносит next", async () => {
    await renderSignInPage({ next: "/share/abc" });

    expect(screen.getByRole("link", { name: "Sign up" })).toHaveAttribute(
      "href",
      "/sign-up?next=%2Fshare%2Fabc",
    );
  });

  it.each([
    "//evil.com",
    "/\\evil.com",
    "https://evil.com",
    "javascript:alert(1)",
    "/\t/evil.com",
  ])("опасный next (%j): после входа на главную", async (next) => {
    signInSucceeds();
    await renderSignInPage({ next });

    expect(screen.getByRole("link", { name: "Sign up" })).toHaveAttribute(
      "href",
      "/sign-up",
    );

    submitSignIn();

    await waitFor(() => {
      expect(replace).toHaveBeenCalledWith("/");
    });
  });

  // Форма проверяет next ещё раз там, где его использует: prop безопасен
  // ровно настолько, насколько его передавший.
  it("форма сама отбрасывает опасный next из prop", async () => {
    signInSucceeds();
    render(<SignInForm next="//evil.com" />);

    submitSignIn();

    await waitFor(() => {
      expect(replace).toHaveBeenCalledWith("/");
    });
  });

  it("повторённый next (массив) игнорирует", async () => {
    signInSucceeds();
    await renderSignInPage({ next: ["/share/abc", "/share/def"] });

    submitSignIn();

    await waitFor(() => {
      expect(replace).toHaveBeenCalledWith("/");
    });
  });
});
