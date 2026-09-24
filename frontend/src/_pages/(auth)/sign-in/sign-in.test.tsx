import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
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

const submitSignIn = (): void => {
  fireEvent.input(screen.getByLabelText("Email"), {
    target: { value: "ada@example.com" },
  });
  fireEvent.input(screen.getByLabelText("Password"), {
    target: { value: "lovelace1" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
};

afterEach(() => {
  vi.clearAllMocks();
});

// Страница — только своё содержимое. Оболочку и правую полосу даёт групповой
// layout (ADR-0004), и проверяются они в auth-layout.test.tsx и в тестах самих
// полос: отрендерить страницу в одиночку и увидеть их больше нельзя.
describe("SignInPage", () => {
  it("несёт заголовок и подзаголовок входа", () => {
    render(<SignInPage />);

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

  it("показывает форму входа", () => {
    render(<SignInPage />);

    expect(screen.getByLabelText("Email")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign in" })).toBeInTheDocument();
  });

  it("уводит на регистрацию", () => {
    render(<SignInPage />);

    expect(screen.getByRole("link", { name: "Sign up" })).toHaveAttribute(
      "href",
      "/sign-up",
    );
  });

  it("после успешного входа уводит на главную", async () => {
    vi.mocked(userSignInAction).mockResolvedValue({
      status: "success",
      data: { message: "Signed in successfully", email: "ada@example.com" },
    });
    render(<SignInPage />);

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
    render(<SignInPage />);

    submitSignIn();

    await waitFor(() => {
      expect(userSignInAction).toHaveBeenCalledOnce();
    });
    expect(replace).not.toHaveBeenCalled();
  });
});
