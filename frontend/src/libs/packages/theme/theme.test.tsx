import { act, render, screen } from "@testing-library/react";
import { type FC } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  getThemeChoice,
  setThemeChoice,
  useResolvedTheme,
  useThemeChoice,
} from "./theme";
import {
  DARK_THEME_COLOR,
  getThemeScript,
  LIGHT_THEME_COLOR,
  THEME_STORAGE_KEY,
} from "~/libs/helpers/get-theme-script.helper";

type Media = {
  matches: boolean;
  listeners: Set<() => void>;
};

const media: Media = { matches: false, listeners: new Set() };

const setOsDark = (matches: boolean): void => {
  media.matches = matches;
  act(() => {
    for (const listener of media.listeners) {
      listener();
    }
  });
};

const Probe: FC = () => {
  const choice = useThemeChoice();
  const resolved = useResolvedTheme();

  return <p>{`${String(choice)}/${String(resolved)}`}</p>;
};

const root = document.documentElement;

beforeEach(() => {
  media.matches = false;
  media.listeners.clear();
  vi.stubGlobal("matchMedia", () => ({
    get matches() {
      return media.matches;
    },
    addEventListener: (_type: string, listener: () => void) =>
      media.listeners.add(listener),
    removeEventListener: (_type: string, listener: () => void) =>
      media.listeners.delete(listener),
  }));
  localStorage.clear();
  root.classList.remove("dark");
  root.style.colorScheme = "";
  document.head.innerHTML = `<meta name=${JSON.stringify("theme-color")} content="#fff"><meta name=${JSON.stringify("theme-color")} content="#000">`;
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("theme store", () => {
  it("reads no key, junk and a throwing storage as system", () => {
    expect(getThemeChoice()).toBe("system");
    localStorage.setItem(THEME_STORAGE_KEY, "junk");
    expect(getThemeChoice()).toBe("system");
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("denied");
    });
    expect(getThemeChoice()).toBe("system");
  });

  it("reads the real choice after the first render", () => {
    render(<Probe />);

    expect(screen.getByText("system/light")).toBeInTheDocument();
  });

  it("follows the OS while in system and stops following when explicit", () => {
    render(<Probe />);
    setOsDark(true);

    expect(root).toHaveClass("dark");
    expect(root.style.colorScheme).toBe("dark");
    expect(screen.getByText("system/dark")).toBeInTheDocument();
    expect(
      [...document.querySelectorAll("meta")].map((tag) =>
        tag.getAttribute("content"),
      ),
    ).toEqual([DARK_THEME_COLOR, DARK_THEME_COLOR]);

    act(() => {
      setThemeChoice("light");
    });
    expect(root).not.toHaveClass("dark");
    expect(document.querySelector("meta")?.getAttribute("content")).toBe(
      LIGHT_THEME_COLOR,
    );
    setOsDark(false);
    setOsDark(true);
    expect(root).not.toHaveClass("dark");
    expect(screen.getByText("light/light")).toBeInTheDocument();
  });

  it("writes the key for light and dark and removes it for system", () => {
    act(() => {
      setThemeChoice("dark");
    });
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
    expect(root).toHaveClass("dark");

    act(() => {
      setThemeChoice("system");
    });
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
    expect(root).not.toHaveClass("dark");
  });

  it("follows another tab's change through the storage event", () => {
    render(<Probe />);
    localStorage.setItem(THEME_STORAGE_KEY, "dark");
    act(() => {
      window.dispatchEvent(
        new StorageEvent("storage", { key: THEME_STORAGE_KEY }),
      );
    });

    expect(root).toHaveClass("dark");
    expect(screen.getByText("dark/dark")).toBeInTheDocument();

    localStorage.setItem(THEME_STORAGE_KEY, "light");
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: "other" }));
    });
    expect(root).toHaveClass("dark");
  });

  it("switches transitions off for a frame while the class changes", () => {
    const frames: FrameRequestCallback[] = [];

    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) =>
      frames.push(callback),
    );
    act(() => {
      setThemeChoice("dark");
    });
    expect(document.head.querySelector("style")?.textContent).toContain(
      "transition: none",
    );
    act(() => {
      frames.shift()?.(0);
    });
    act(() => {
      frames.shift()?.(0);
    });
    expect(document.head.querySelector("style")).toBeNull();
  });
  describe("with the head script's observer still alive", () => {
    const colors = (): (string | null)[] =>
      [...document.querySelectorAll("meta")].map((tag) =>
        tag.getAttribute("content"),
      );

    // The real script, run against the page's own document.
    const runScript = (): void => {
      new Function("localStorage", "document", "matchMedia", getThemeScript())(
        localStorage,
        document,
        window.matchMedia,
      );
    };

    it("does not undo a later OS switch when the head changes", async () => {
      media.matches = true;
      runScript();
      expect(colors()).toEqual([DARK_THEME_COLOR, DARK_THEME_COLOR]);

      render(<Probe />);
      setOsDark(false);
      await Promise.resolve();
      document.head.append(document.createElement("style"));
      await Promise.resolve();

      expect(root).not.toHaveClass("dark");
      expect(colors()).toEqual([LIGHT_THEME_COLOR, LIGHT_THEME_COLOR]);
    });

    it("does not undo a choice made in the settings", async () => {
      localStorage.setItem(THEME_STORAGE_KEY, "dark");
      runScript();

      act(() => {
        setThemeChoice("light");
      });
      document.head.append(document.createElement("style"));
      await Promise.resolve();
      expect(colors()).toEqual([LIGHT_THEME_COLOR, LIGHT_THEME_COLOR]);

      act(() => {
        setThemeChoice("dark");
      });
      document.head.append(document.createElement("style"));
      await Promise.resolve();
      expect(colors()).toEqual([DARK_THEME_COLOR, DARK_THEME_COLOR]);
    });
  });
});
