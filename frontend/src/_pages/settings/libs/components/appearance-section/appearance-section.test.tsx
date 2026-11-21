import { act, fireEvent, render, screen } from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppearanceSection } from "./appearance-section";
import { THEME_STORAGE_KEY } from "~/libs/helpers/get-theme-script.helper";

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  localStorage.clear();
  document.documentElement.classList.remove("dark");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("AppearanceSection", () => {
  it("checks System with no key and writes the key and the class on a choice", () => {
    render(<AppearanceSection />);

    expect(screen.getByRole("radio", { name: "System" })).toBeChecked();
    fireEvent.click(screen.getByRole("radio", { name: "Dark" }));

    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
    expect(document.documentElement).toHaveClass("dark");
    expect(screen.getByRole("radio", { name: "Dark" })).toBeChecked();

    fireEvent.click(screen.getByRole("radio", { name: "Light" }));
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("light");
    expect(document.documentElement).not.toHaveClass("dark");

    fireEvent.click(screen.getByRole("radio", { name: "System" }));
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
  });

  it("checks no option on the server and hydrates without errors", async () => {
    localStorage.setItem(THEME_STORAGE_KEY, "dark");

    const html = renderToString(<AppearanceSection />);

    expect(html).not.toContain(`aria-checked=${JSON.stringify("true")}`);

    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const container = document.createElement("div");

    container.innerHTML = html;
    document.body.append(container);
    await act(async () => {
      hydrateRoot(container, <AppearanceSection />);
    });

    expect(error).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    expect(
      container
        .querySelector(`button[value=${JSON.stringify("dark")}]`)
        ?.getAttribute("aria-checked"),
    ).toBe("true");
    container.remove();
  });
});
