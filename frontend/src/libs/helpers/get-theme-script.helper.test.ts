import { describe, expect, it } from "vitest";
import {
  DARK_THEME_COLOR,
  getThemeScript,
  LIGHT_THEME_COLOR,
  THEME_STORAGE_KEY,
} from "./get-theme-script.helper";

type Run = {
  classes: string[];
  colorScheme: string;
  contents: string[];
};

// Runs the script against fakes of the three browser objects it touches.
const run = (
  read: () => string | null,
  _options: object = {},
  { isSystemDark = false, readyState = "complete" } = {},
): Run => {
  const result: Run = { classes: [], colorScheme: "", contents: [] };
  const tags = [0, 1].map(() => ({
    setAttribute: (name: string, value: string): void => {
      if (name === "content") {
        result.contents.push(value);
      }
    },
  }));
  const fakeDocument = {
    documentElement: {
      classList: {
        add: (name: string): number => result.classes.push(name),
        contains: (name: string): boolean => result.classes.includes(name),
      },
      style: {
        set colorScheme(value: string) {
          result.colorScheme = value;
        },
      },
    },
    readyState,
    querySelectorAll: (): typeof tags => tags,
    addEventListener: (_name: string, callback: () => void): void => {
      callback();
    },
  };

  new Function("localStorage", "document", "matchMedia", getThemeScript())(
    {
      getItem: (key: string) => {
        expect(key).toBe(THEME_STORAGE_KEY);

        return read();
      },
    },
    fakeDocument,
    () => ({ matches: isSystemDark }),
  );

  return result;
};

describe("getThemeScript", () => {
  it("stores the choice under the key driftless-theme", () => {
    expect(THEME_STORAGE_KEY).toBe("driftless-theme");
  });

  it("sets the dark class, color-scheme and the window colour for dark", () => {
    const result = run(() => "dark");

    expect(result.classes).toEqual(["dark"]);
    expect(result.colorScheme).toBe("dark");
    expect(result.contents).toEqual([DARK_THEME_COLOR, DARK_THEME_COLOR]);
  });

  it("waits for the parsed document before rewriting the window colour", () => {
    const result = run(() => "dark", {}, { readyState: "loading" });

    expect(result.contents).toEqual([DARK_THEME_COLOR, DARK_THEME_COLOR]);
  });

  it("follows a dark OS with no key", () => {
    const result = run(() => null, {}, { isSystemDark: true });

    expect(result.classes).toEqual(["dark"]);
    expect(result.colorScheme).toBe("dark");
    expect(result.contents).toEqual([DARK_THEME_COLOR, DARK_THEME_COLOR]);
  });

  it("stays light with no key on a light OS and leaves the tags alone", () => {
    expect(run(() => null, {}, { isSystemDark: false })).toEqual({
      classes: [],
      colorScheme: "",
      contents: [],
    });
  });

  it.each([
    ["system", "system"],
    ["junk", "{}"],
    ["empty", ""],
    ["Dark in another case", "Dark"],
  ])("follows the OS for %s", (_name, value) => {
    expect(run(() => value, {}, { isSystemDark: true }).classes).toEqual([
      "dark",
    ]);
    expect(run(() => value, {}, { isSystemDark: false }).classes).toEqual([]);
  });

  it("keeps an explicit light on a dark OS and paints the light colour", () => {
    const result = run(() => "light", {}, { isSystemDark: true });

    expect(result.classes).toEqual([]);
    expect(result.colorScheme).toBe("");
    expect(result.contents).toEqual([LIGHT_THEME_COLOR, LIGHT_THEME_COLOR]);
  });

  it("keeps an explicit dark on a light OS", () => {
    expect(run(() => "dark", {}, { isSystemDark: false }).classes).toEqual([
      "dark",
    ]);
  });

  it("follows the OS when the storage throws", () => {
    const read = (): never => {
      throw new Error("denied");
    };

    expect(run(read, {}, { isSystemDark: true }).classes).toEqual(["dark"]);
    expect(run(read, {}, { isSystemDark: false }).classes).toEqual([]);
  });
});
