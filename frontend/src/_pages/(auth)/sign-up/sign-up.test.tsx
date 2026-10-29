import { fireEvent, render, screen, waitFor } from "@testing-library/react";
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
import { userSignUpAction } from "~/packages/users/users";

// Форма после успешного входа уводит на главную через useRouter, а вне App
// Router он падает: роутер подменяется.
const replace = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: (): { replace: typeof replace } => ({ replace }),
}));

// Действие ходит в backend и ставит cookie — здесь проверяется только форма.
vi.mock("~/packages/users/users", () => ({ userSignUpAction: vi.fn() }));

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
  globalThis.indexedDB = new IDBFactory();
});

afterEach(() => {
  vi.clearAllMocks();
});

// Страница — только своё содержимое. Оболочку и правую полосу даёт групповой
// layout (ADR-0004), и проверяются они в auth-layout.test.tsx и в тестах самих
// полос: отрендерить страницу в одиночку и увидеть их больше нельзя.
describe("SignUpPage", () => {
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
