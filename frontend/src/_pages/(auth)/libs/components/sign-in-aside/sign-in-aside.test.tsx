import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { SignInAside } from "./sign-in-aside";

// Текст записан литералом, а не импортом из компонента: сравнение с тем же
// значением, которое проверяешь, правку текста не ловит (урок тикета tooling/01).
describe("SignInAside", () => {
  it("сама рендерит ландмарк со своим именем", () => {
    render(<SignInAside />);

    expect(
      screen.getByRole("complementary", { name: "Why write things down" }),
    ).toBeInTheDocument();
  });

  it("несёт цитату дословно", () => {
    render(<SignInAside />);

    expect(
      screen.getByText(
        "“A mind needs books as a sword needs a whetstone, if it is to keep its edge.”",
      ),
    ).toBeVisible();
  });

  it("подписывает цитату автором и источником", () => {
    render(<SignInAside />);

    expect(
      screen.getByText("Tyrion Lannister · A Game of Thrones"),
    ).toBeVisible();
  });

  it("размечает цитату как blockquote, а не как пару дивов", () => {
    const { container } = render(<SignInAside />);

    const quote = container.querySelector("blockquote");

    expect(quote).not.toBeNull();
    expect(quote?.querySelector("footer")).not.toBeNull();
  });
});
