import { describe, expect, it } from "vitest";
import {
  DARK_THEME_COLOR,
  getThemeScript,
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
  options: Parameters<typeof getThemeScript>[0] = {},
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
      classList: { add: (name: string): number => result.classes.push(name) },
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

  new Function(
    "localStorage",
    "document",
    "matchMedia",
    getThemeScript(options),
  )(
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

  it.each([
    ["no key", null],
    ["light", "light"],
    ["system (off until the switch)", "system"],
    ["Dark in another case", "Dark"],
    ["junk", "{}"],
    ["empty", ""],
  ])("leaves the light theme for %s", (_name, value) => {
    const result = run(() => value, {}, { isSystemDark: true });

    expect(result).toEqual({ classes: [], colorScheme: "", contents: [] });
  });

  it("leaves the light theme when the storage throws", () => {
    const result = run(() => {
      throw new Error("denied");
    });

    expect(result).toEqual({ classes: [], colorScheme: "", contents: [] });
  });

  it("follows the system for the system value once enabled", () => {
    expect(
      run(() => "system", { isSystemEnabled: true }, { isSystemDark: true })
        .classes,
    ).toEqual(["dark"]);
    expect(
      run(() => "system", { isSystemEnabled: true }, { isSystemDark: false })
        .classes,
    ).toEqual([]);
  });
});
