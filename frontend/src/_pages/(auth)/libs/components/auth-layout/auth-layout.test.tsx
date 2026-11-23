import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AuthLayout } from "./auth-layout";

// То, что раньше проверялось рендером страницы целиком: оболочка и слот под
// полосу. После перестановки layout'а (ADR-0004) композицию собирает Next по
// маршрутам, и ближе к ней компонентный тест не подберётся — здесь проверяется
// контракт самого layout'а: он даёт оболочку и показывает то, что положили в слот.
describe("AuthLayout", () => {
  it("даёт логотип со ссылкой на корень", () => {
    render(<AuthLayout aside={null}>содержимое</AuthLayout>);

    expect(screen.getByRole("link", { name: "Larption" })).toHaveAttribute(
      "href",
      "/",
    );
  });

  it("кладёт содержимое страницы в main", () => {
    render(<AuthLayout aside={null}>содержимое страницы</AuthLayout>);

    expect(screen.getByRole("main")).toHaveTextContent("содержимое страницы");
  });

  it("показывает то, что положили в слот aside", () => {
    render(
      <AuthLayout aside={<aside aria-label="Полоса">полоса</aside>}>
        содержимое
      </AuthLayout>,
    );

    expect(
      screen.getByRole("complementary", { name: "Полоса" }),
    ).toHaveTextContent("полоса");
  });

  it("не рисует ничего лишнего, когда слот пуст", () => {
    render(<AuthLayout aside={null}>содержимое</AuthLayout>);

    expect(screen.queryByRole("complementary")).toBeNull();
  });
});
