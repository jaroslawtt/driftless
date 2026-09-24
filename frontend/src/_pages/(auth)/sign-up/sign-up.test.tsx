import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SignUpPage } from "./sign-up";

// Форма после успешного входа уводит на главную через useRouter, а вне App
// Router он падает: роутер подменяется.
const replace = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: (): { replace: typeof replace } => ({ replace }),
}));

// Страница — только своё содержимое. Оболочку и правую полосу даёт групповой
// layout (ADR-0004), и проверяются они в auth-layout.test.tsx и в тестах самих
// полос: отрендерить страницу в одиночку и увидеть их больше нельзя.
describe("SignUpPage", () => {
  it("несёт заголовок и подзаголовок регистрации", () => {
    render(<SignUpPage />);

    expect(
      screen.getByRole("heading", { level: 1, name: "Create your account" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Free for one workspace. No card required."),
    ).toBeVisible();
  });

  it("показывает форму регистрации", () => {
    render(<SignUpPage />);

    expect(screen.getByLabelText("Email")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Create account" }),
    ).toBeInTheDocument();
  });

  it("уводит на вход", () => {
    render(<SignUpPage />);

    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute(
      "href",
      "/sign-in",
    );
  });
});
