import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SignUpAside } from "./sign-up-aside";

// Тексты записаны литералами, а не импортом из компонента: сравнение с тем же
// значением, которое проверяешь, правку текста не ловит (урок тикета tooling/01).
describe("SignUpAside", () => {
  it("сама рендерит ландмарк со своим именем", () => {
    render(<SignUpAside />);

    expect(
      screen.getByRole("complementary", { name: "Why Larption" }),
    ).toBeInTheDocument();
  });

  it("несёт заголовок полосы дословно", () => {
    render(<SignUpAside />);

    expect(
      screen.getByRole("heading", {
        level: 2,
        name: "Notes that stay in sync while your team types.",
      }),
    ).toBeInTheDocument();
  });

  it("перечисляет три свойства списком, а не дивами", () => {
    render(<SignUpAside />);

    const points = screen.getAllByRole("listitem");

    expect(points).toHaveLength(3);
    expect(points.map((point) => point.textContent)).toEqual([
      "Live cursorsSee who is writing, and where, as it happens.",
      "Works offlineKeep writing on a bad connection; edits merge on reconnect.",
      "Full historyEvery version is kept, so nothing is ever overwritten.",
    ]);
  });

  it("прячет декоративные аватары от скринридера, а подпись оставляет текстом", () => {
    render(<SignUpAside />);

    const initials = screen.getByText("MK");

    expect(initials.closest("[aria-hidden]")).not.toBeNull();
    expect(
      screen.getByText("Used by small teams who write together every day."),
    ).toBeVisible();
  });

  // jsdom computes no CSS variables, so the test holds what decides the colours
  // in both themes: every circle and its initials are token classes (the dark
  // values are set in `.dark`; theme-contrast.test.ts has the ratios), never a
  // literal that stays the same on a dark strip.
  describe.each(["light", "dark"] as const)("%s theme", (theme) => {
    beforeEach(() => {
      document.documentElement.classList.toggle("dark", theme === "dark");
    });

    afterEach(() => {
      document.documentElement.classList.remove("dark");
    });

    it("paints the avatars with theme tokens only", () => {
      render(<SignUpAside />);

      const classes = ["MK", "AL", "IV"].map(
        (initials) => screen.getByText(initials).className,
      );

      expect(classes[0]).toContain("bg-primary text-primary-foreground");
      expect(classes[1]).toContain("bg-avatar-medium text-primary-foreground");
      expect(classes[2]).toContain("bg-avatar-mid text-avatar-mid-foreground");

      for (const value of classes) {
        expect(value).not.toMatch(/#|white|black/);
      }
    });
  });
});
