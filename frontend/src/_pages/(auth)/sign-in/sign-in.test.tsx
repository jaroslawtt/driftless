import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SignInForm } from "../libs/components/components";
import { SignInPage } from "./sign-in";
import { userSignInAction } from "~/packages/users/users";

// Форма после успешного входа уводит на главную через useRouter, а вне App
// Router он падает: роутер подменяется.
const replace = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: (): { replace: typeof replace } => ({ replace }),
}));

// Действие ходит в backend и ставит cookie — здесь проверяется только форма.
vi.mock("~/packages/users/users", () => ({ userSignInAction: vi.fn() }));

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
    data: { message: "Signed in successfully", email: "ada@example.com" },
  });
};

afterEach(() => {
  vi.clearAllMocks();
});

// Страница — только своё содержимое. Оболочку и правую полосу даёт групповой
// layout (ADR-0004), и проверяются они в auth-layout.test.tsx и в тестах самих
// полос: отрендерить страницу в одиночку и увидеть их больше нельзя.
describe("SignInPage", () => {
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
