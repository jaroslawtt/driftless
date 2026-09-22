import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { SignInPage } from "./sign-in";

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
});
