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
import { SignUpForm } from "../libs/components/components";
import { SignUpPage } from "./sign-up";
import {
  readLastUser,
  writeLastUser,
} from "~/libs/packages/local-copies/local-copies";
import { getGoogleEnabled } from "~/packages/google-sign-in/api/api";
import { userSignUpAction } from "~/packages/users/users";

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
vi.mock("~/packages/users/users", () => ({ userSignUpAction: vi.fn() }));

// Запись meta.lastUser, которую тест держит до release(); isHanging — не
// отвечает никогда.
const lastUserWrite = vi.hoisted(() => ({
  isHeld: false,
  isHanging: false,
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

      if (lastUserWrite.isHanging) {
        return new Promise(() => undefined);
      }

      if (!lastUserWrite.isHeld) {
        return actual.writeLastUser(user);
      }

      return new Promise((resolve) => {
        lastUserWrite.release = (): void => {
          void actual.writeLastUser(user).then(resolve);
        };
      });
    },
  };
});

// Страница — async server component: её результат рендерится как обычный
// элемент. searchParams — то, что Next отдаёт уже раскодированным.
const renderSignUpPage = async (
  searchParams: Record<string, string | string[]> = {},
): Promise<void> => {
  render(await SignUpPage({ searchParams: Promise.resolve(searchParams) }));
};

const submitSignUp = (): void => {
  fireEvent.input(screen.getByLabelText("Full name"), {
    target: { value: "Ada Lovelace" },
  });
  fireEvent.input(screen.getByLabelText("Email"), {
    target: { value: "ada@example.com" },
  });
  fireEvent.input(screen.getByLabelText("Password"), {
    target: { value: "lovelace1" },
  });
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(screen.getByRole("button", { name: "Create account" }));
};

const signUpSucceeds = (): void => {
  vi.mocked(userSignUpAction).mockResolvedValue({
    status: "success",
    data: {
      message: "Account created successfully",
      userId: "user-a",
      email: "ada@example.com",
    },
  });
};

beforeEach(() => {
  vi.mocked(getGoogleEnabled).mockResolvedValue(false);
  globalThis.indexedDB = new IDBFactory();
  lastUserWrite.isHeld = false;
  lastUserWrite.isHanging = false;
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
describe("SignUpPage", () => {
  it("draws Continue with Google only when the backend has Google on", async () => {
    await renderSignUpPage();

    expect(
      screen.queryByRole("link", { name: "Continue with Google" }),
    ).toBeNull();

    cleanup();
    vi.mocked(getGoogleEnabled).mockResolvedValue(true);
    await renderSignUpPage({ next: "/documents/1" });

    expect(
      screen
        .getByRole("link", { name: "Continue with Google" })
        .getAttribute("href"),
    ).toBe("/api/auth/google/start?next=%2Fdocuments%2F1");
  });

  it("несёт заголовок и подзаголовок регистрации", async () => {
    await renderSignUpPage();

    expect(
      screen.getByRole("heading", { level: 1, name: "Create your account" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Free for one workspace. No card required."),
    ).toBeVisible();
  });

  it("показывает форму регистрации", async () => {
    await renderSignUpPage();

    expect(screen.getByLabelText("Email")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Create account" }),
    ).toBeInTheDocument();
  });

  it("уводит на вход", async () => {
    await renderSignUpPage();

    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute(
      "href",
      "/sign-in",
    );
  });

  it("после регистрации уводит на главную", async () => {
    signUpSucceeds();
    await renderSignUpPage();

    submitSignUp();

    await waitFor(() => {
      expect(replace).toHaveBeenCalledWith("/");
    });
  });

  // Последний вошедший пользователь (ADR-0014, решение 7; ревью PR #84).
  it("после регистрации meta.lastUser — новый пользователь, поверх прежнего", async () => {
    await writeLastUser({ userId: "user-b", email: "grace@example.com" });
    signUpSucceeds();
    await renderSignUpPage();

    submitSignUp();

    await waitFor(async () => {
      expect(await readLastUser()).toEqual({
        user: { userId: "user-a", email: "ada@example.com" },
      });
    });
  });

  it("переход после регистрации ждёт записи meta.lastUser", async () => {
    lastUserWrite.isHeld = true;
    signUpSucceeds();
    await renderSignUpPage();

    submitSignUp();

    await waitFor(() => {
      expect(lastUserWrite.calls).toBe(1);
    });
    expect(replace).not.toHaveBeenCalled();

    lastUserWrite.release();

    await waitFor(() => {
      expect(replace).toHaveBeenCalledWith("/");
    });
  });

  it("запись meta.lastUser не отвечает — переход через 1.5 s всё равно", async () => {
    lastUserWrite.isHanging = true;
    signUpSucceeds();
    await renderSignUpPage();

    // Только setTimeout и clearTimeout. Ни waitFor из testing-library (не
    // заканчивается под поддельным setTimeout), ни vi.waitFor (двигает
    // поддельное время) здесь не годятся: запись ждётся по микрозадачам.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    submitSignUp();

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

  // Возврат по next (ADR-0008, решение 2): регистрация по ссылке Sign up со
  // страницы входа возвращает туда же, куда вёл бы вход.
  it("после регистрации возвращает на next", async () => {
    signUpSucceeds();
    await renderSignUpPage({ next: "/share/abc" });

    submitSignUp();

    await waitFor(() => {
      expect(replace).toHaveBeenCalledWith("/share/abc");
    });
  });

  it("ссылка на вход переносит next", async () => {
    await renderSignUpPage({ next: "/share/abc" });

    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute(
      "href",
      "/sign-in?next=%2Fshare%2Fabc",
    );
  });

  it("форма сама отбрасывает опасный next из prop", async () => {
    signUpSucceeds();
    render(<SignUpForm next="/\evil.com" />);

    submitSignUp();

    await waitFor(() => {
      expect(replace).toHaveBeenCalledWith("/");
    });
  });

  it.each(["//evil.com", "/\\evil.com", "https://evil.com"])(
    "опасный next (%j): после регистрации на главную",
    async (next) => {
      signUpSucceeds();
      await renderSignUpPage({ next });

      expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute(
        "href",
        "/sign-in",
      );

      submitSignUp();

      await waitFor(() => {
        expect(replace).toHaveBeenCalledWith("/");
      });
    },
  );
});
