import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AppErrorPage } from "./app-error";
import { userSignOutAction } from "~/packages/users/users";

// Действие выхода ходит в backend и ставит cookie — здесь проверяется только,
// что страница ошибки его предлагает.
vi.mock("~/packages/users/users", () => ({
  userSignOutAction: vi.fn(() => Promise.resolve()),
}));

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
