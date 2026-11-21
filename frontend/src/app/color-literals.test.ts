import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Colours come from the tokens of globals.css (ADR-0028, decision 11), so the
// dark theme can change them. This scan refuses a new literal in the source:
// a hex, `rgb(`, `rgba(`, `hsl(`, `oklch(`, a Tailwind palette class
// (`bg-white`, `text-black`, `bg-zinc-500`, `border-red-300/40`) and an
// arbitrary colour (`bg-[#fff]`). Comments are skipped. Left out of the scan:
// the vendored `ui/`, tests and globals.css, where the tokens are defined.
const SOURCE_ROOT = path.resolve(__dirname, "..");

// The only places a literal is meant to stay (ADR-0028, decision 11).
const ALLOWED = [
  // The Google logo is the brand's own colours.
  "_pages/(auth)/libs/components/google-button/google-button.tsx",
  // The caret colour is read by a library as a hex.
  "_pages/document-editor/libs/extensions/document-collaboration-caret.extension.ts",
  // A manifest holds one colour and no variables.
  "app/manifest.ts",
  // `viewport.themeColor` is a meta tag, not CSS.
  "app/layout.tsx",
  // The `theme-color` of the dark theme, written by the head script.
  "libs/helpers/get-theme-script.helper.ts",
] as const;

const PALETTES =
  "slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose";
const UTILITIES =
  "bg|text|border|ring|ring-offset|fill|stroke|from|via|to|outline|decoration|shadow|divide|accent|caret|placeholder|border-[xytblrse]";

const PATTERNS = [
  // `\b` would treat `_` as a word character and miss `0_4px_rgb(`, and
  // `_#fff` inside an arbitrary value: refuse only a letter or digit around.
  ["hex", /#[0-9a-fA-F]{3,8}(?![0-9A-Za-z])/],
  [
    "colour function",
    /(?<![A-Za-z])(?:rgba?|hsla?|oklch|oklab|lab|lch|hwb|color)\(/,
  ],
  [
    "palette class",
    new RegExp(
      `(?<![A-Za-z0-9-])(?:${UTILITIES})-(?:white|black|(?:${PALETTES})-\\d{2,3})(?![A-Za-z0-9-])`,
    ),
  ],
  [
    "arbitrary colour",
    /(?:bg|text|border|ring|fill|stroke)-\[(?:#|rgb|hsl|oklch)/,
  ],
] as const;

const stripComments = (text: string): string =>
  text
    .replaceAll(/\/\*[\s\S]*?\*\//g, (match) => match.replaceAll(/[^\n]/g, " "))
    .replaceAll(/(^|[^:\\"'`])\/\/.*$/gm, "$1");

const walk = (directory: string): string[] =>
  readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(directory, entry.name);

    if (entry.isDirectory()) {
      return entry.name === "node_modules" || entry.name === "ui"
        ? []
        : walk(full);
    }

    return /\.(?:ts|tsx|css)$/.test(entry.name) &&
      !/\.test\.tsx?$/.test(entry.name) &&
      entry.name !== "globals.css"
      ? [full]
      : [];
  });

const getLiterals = (source: string): string[] =>
  stripComments(source)
    .split("\n")
    .flatMap((line, index) => {
      const kinds = PATTERNS.filter(([, pattern]) => pattern.test(line)).map(
        ([kind]) => kind,
      );

      return kinds.length > 0
        ? [`${index + 1}: ${kinds.join(", ")}: ${line.trim().slice(0, 100)}`]
        : [];
    });

describe("colour literals", () => {
  it("finds a literal of every kind and skips comments", () => {
    const found = getLiterals(
      [
        "const a = #18181B;",
        "const b = rgb(0 0 0 / 0.07);",
        "const c = oklch(0.2 0 0);",
        "const d = hsl(0 0% 0%);",
        "const e = bg-white text-zinc-500 border-red-300/40;",
        "const f = bg-[#18181B];",
        "// #ff0 in a comment, bg-black",
        "/* rgb(0 0 0) */",
        "const g = https://example.com/#top;",
        "const h = bg-background text-foreground bg-black/10;",
        "const i = hover:shadow-[0_4px_14px_rgb(0_0_0/0.07)];",
        "const j = shadow-[0_4px_14px_oklch(0_0_0/0.07)];",
        "const k = shadow-[0_4px_#18181b_x];",
        "const l = shadow-[0_4px_bg-white];",
        "const m = ring-offset-background shadow-md;",
      ].join("\n"),
    );

    expect(found.map((item) => item.split(":")[0])).toEqual([
      "1",
      "2",
      "3",
      "4",
      "5",
      "6",
      "10",
      "11",
      "12",
      "13",
      "14",
    ]);
  });

  it("has no literal outside the five allowed files", () => {
    const offenders = walk(SOURCE_ROOT)
      .map((file) => path.relative(SOURCE_ROOT, file).replaceAll("\\", "/"))
      .filter((file) => !(ALLOWED as readonly string[]).includes(file))
      .flatMap((file) =>
        getLiterals(readFileSync(path.join(SOURCE_ROOT, file), "utf8")).map(
          (item) => `${file}:${item}`,
        ),
      );

    expect(offenders).toEqual([]);
  });

  it("lists exactly five allowed files, all of which exist", () => {
    expect(ALLOWED).toHaveLength(5);

    for (const file of ALLOWED) {
      expect(() => readFileSync(path.join(SOURCE_ROOT, file))).not.toThrow();
    }
  });
});
