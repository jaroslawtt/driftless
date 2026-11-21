import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DOCUMENT_COLORS } from "~/_pages/documents/libs/constants/constants";

// One test for the contrast of both themes (ADR-0028, decisions 10 and 13).
// It reads `:root` and `.dark` of globals.css, turns every value (OKLCH, hex,
// OKLCH with alpha) into sRGB, takes WCAG 2 relative luminance and the ratio
// (L1 + 0.05) / (L2 + 0.05), and checks the same list of pairs against the
// thresholds on both themes. It replaces access-contrast.test.ts and
// document-colors.test.ts. A palette that has no dark value yet (the document
// palettes, ticket dark-theme/03) has its pairs in `LIGHT_ONLY_PAIRS`; ticket
// 03 moves them into `PAIRS`.
const globals = readFileSync(path.resolve(__dirname, "globals.css"), "utf8");

type Color = { rgb: number[]; alpha: number };

const TEXT = 4.5;
const GRAPHIC = 3;

const stripComments = (text: string): string =>
  text.replaceAll(/\/\*[\s\S]*?\*\//g, "");

// The body of the block that opens with `header` at the start of a line, with
// its nested braces balanced.
const getBlock = (source: string, header: string): string => {
  const start = source.indexOf(header);

  if (start === -1) {
    throw new Error(`No block "${header}" in globals.css`);
  }

  let depth = 0;

  for (let index = source.indexOf("{", start); index < source.length; index++) {
    if (source[index] === "{") {
      depth += 1;
    } else if (source[index] === "}") {
      depth -= 1;

      if (depth === 0) {
        return source.slice(source.indexOf("{", start) + 1, index);
      }
    }
  }

  throw new Error(`Block "${header}" is not closed`);
};

const getDeclarations = (block: string): Map<string, string> => {
  const result = new Map<string, string>();

  for (const match of block.matchAll(/^\s*(--[a-z0-9-]+):\s*([^;]+);/gm)) {
    if (match[1] !== undefined && match[2] !== undefined) {
      result.set(match[1], match[2].trim());
    }
  }

  return result;
};

const clean = stripComments(globals);
const light = getDeclarations(getBlock(clean, "\n:root {"));
const dark = getDeclarations(getBlock(clean, "\n.dark {"));
const print = getDeclarations(
  getBlock(getBlock(clean, "@media print {"), ":root,"),
);

const encode = (linear: number): number =>
  linear <= 0.003_130_8 ? 12.92 * linear : 1.055 * linear ** (1 / 2.4) - 0.055;
const decode = (channel: number): number =>
  channel <= 0.040_45 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
const clamp = (value: number): number => Math.min(1, Math.max(0, value));

const fromOklch = (lightness: number, chroma: number, hue: number): Color => {
  const a = chroma * Math.cos((hue * Math.PI) / 180);
  const b = chroma * Math.sin((hue * Math.PI) / 180);
  const l = (lightness + 0.396_337_777_4 * a + 0.215_803_757_3 * b) ** 3;
  const m = (lightness - 0.105_561_345_8 * a - 0.063_854_172_8 * b) ** 3;
  const s = (lightness - 0.089_484_177_5 * a - 1.291_485_548 * b) ** 3;

  return {
    rgb: [
      4.076_741_662_1 * l - 3.307_711_591_3 * m + 0.230_969_929_2 * s,
      -1.268_438_004_6 * l + 2.609_757_401_1 * m - 0.341_319_396_5 * s,
      -0.004_196_086_3 * l - 0.703_418_614_7 * m + 1.707_614_701 * s,
    ].map((value) => clamp(encode(clamp(value))) * 255),
    alpha: 1,
  };
};

const parseColor = (text: string): Color => {
  const hex = /^#([0-9a-f]{6})$/i.exec(text);

  if (hex?.[1] !== undefined) {
    const value = Number.parseInt(hex[1], 16);

    return {
      rgb: [(value >> 16) & 255, (value >> 8) & 255, value & 255],
      alpha: 1,
    };
  }

  const oklch =
    /^oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+)(%?))?\s*\)$/.exec(
      text,
    );

  if (oklch?.[1] !== undefined && oklch[2] !== undefined) {
    const color = fromOklch(
      Number(oklch[1]),
      Number(oklch[2]),
      Number(oklch[3]),
    );

    if (oklch[4] !== undefined) {
      color.alpha =
        oklch[5] === "%" ? Number(oklch[4]) / 100 : Number(oklch[4]);
    }

    return color;
  }

  throw new Error(`Cannot read the colour "${text}"`);
};

const luminance = ({ rgb }: Color): number => {
  const [red = 0, green = 0, blue = 0] = rgb.map((channel) =>
    decode(channel / 255),
  );

  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
};

const getRatio = (first: Color, second: Color): number => {
  const [high = 0, low = 0] = [luminance(first), luminance(second)].toSorted(
    (left, right) => right - left,
  );

  return (high + 0.05) / (low + 0.05);
};

// A colour with alpha lies over the pair's background, as `--border` does.
const over = (color: Color, base: Color): Color => ({
  rgb: color.rgb.map(
    (channel, index) =>
      channel * color.alpha + (base.rgb[index] ?? 0) * (1 - color.alpha),
  ),
  alpha: 1,
});

const getContrast = (
  palette: Map<string, string>,
  foreground: string,
  background: string,
): number => {
  const read = (name: string): Color => {
    const value = palette.get(`--${name}`);

    if (value === undefined) {
      throw new Error(`No token --${name}`);
    }

    return parseColor(value);
  };
  const base = over(read(background), { rgb: [255, 255, 255], alpha: 1 });

  return getRatio(over(read(foreground), base), base);
};

type Pair = readonly [
  foreground: string,
  background: string,
  threshold: number,
];

const SURFACES = [
  "background",
  "card",
  "popover",
  "muted",
  "sidebar",
  "row-selected",
] as const;

// Every pair is checked on both themes. "Owner" in the table's "Access"
// column is `muted-foreground` on `background` and `row-selected`.
const PAIRS: Pair[] = [
  ...SURFACES.flatMap((surface): Pair[] => [
    ["foreground", surface, TEXT],
    ["foreground-700", surface, TEXT],
    ["foreground-600", surface, TEXT],
    ["muted-foreground", surface, TEXT],
    ["foreground-400", surface, GRAPHIC],
  ]),
  ["muted-foreground", "accent", TEXT],
  ["card-foreground", "card", TEXT],
  ["popover-foreground", "popover", TEXT],
  ["primary-foreground", "primary", TEXT],
  ["secondary-foreground", "secondary", TEXT],
  ["accent-foreground", "accent", TEXT],
  ["sidebar-foreground", "sidebar", TEXT],
  ["sidebar-primary-foreground", "sidebar-primary", TEXT],
  ["sidebar-accent-foreground", "sidebar-accent", TEXT],
  ["primary-foreground", "avatar-medium", TEXT],
  ["foreground-600", "avatar-light", TEXT],
  ["destructive", "background", TEXT],
  ["destructive", "card", TEXT],
  ["destructive", "popover", TEXT],
  ["destructive", "muted", TEXT],
  ["ring", "background", GRAPHIC],
  ["avatar-medium", "background", GRAPHIC],
  ["sidebar-primary", "sidebar", GRAPHIC],
];

// Known misses of the light palette that the epic does not change (spec,
// "Вне эпика"; ADR-0028, decision 13): the dark theme has none of them.
const KNOWN_LIGHT = new Set([
  ...SURFACES.map((surface) => `foreground-400 on ${surface}`),
  "ring on background",
  "destructive on muted",
]);

const DOCUMENT_LETTER_FIGURES = {
  orange: 4.52,
  green: 4.57,
  teal: 4.86,
  pink: 5.14,
  red: 5.3,
  blue: 5.49,
  purple: 5.92,
  indigo: 6.41,
} satisfies Record<(typeof DOCUMENT_COLORS)[number], number>;

// Palettes with no dark value yet (ticket dark-theme/03).
const LIGHT_ONLY_PAIRS: Pair[] = [
  ...DOCUMENT_COLORS.map(
    (key): Pair => [`document-${key}`, `document-${key}-tint`, TEXT],
  ),
  ["table-border", "background", GRAPHIC],
];

const name = ([foreground, background]: Pair): string =>
  `${foreground} on ${background}`;

describe.each([
  ["light", light],
  ["dark", dark],
] as const)("%s theme", (theme, palette) => {
  const merged = new Map([...light, ...(theme === "dark" ? dark : [])]);

  it.each(PAIRS.map((pair) => [name(pair), pair] as const))(
    "%s",
    (_label, pair) => {
      const [foreground, background, threshold] = pair;
      const contrast = getContrast(merged, foreground, background);

      if (theme === "light" && KNOWN_LIGHT.has(name(pair))) {
        expect(contrast).toBeGreaterThan(2);

        return;
      }

      expect(contrast).toBeGreaterThanOrEqual(threshold);
    },
  );

  it("sets every token the pairs read", () => {
    const names = new Set(PAIRS.flatMap(([first, second]) => [first, second]));

    for (const token of names) {
      expect(palette.has(`--${token}`)).toBe(true);
    }
  });
});

describe("light theme: figures", () => {
  it("--muted-foreground on --muted is at least 4.5:1 (4.54:1)", () => {
    expect(getContrast(light, "muted-foreground", "muted")).toBeCloseTo(
      4.54,
      2,
    );
  });

  it.each(LIGHT_ONLY_PAIRS.map((pair) => [name(pair), pair] as const))(
    "%s",
    (_label, [foreground, background, threshold]) => {
      expect(getContrast(light, foreground, background)).toBeGreaterThanOrEqual(
        threshold,
      );
    },
  );

  it.each(DOCUMENT_COLORS)(
    "%s: the letter's figure in the comment of globals.css is the real one",
    (key) => {
      expect(
        getContrast(light, `document-${key}`, `document-${key}-tint`),
      ).toBeCloseTo(DOCUMENT_LETTER_FIGURES[key], 2);
    },
  );

  it.each(DOCUMENT_COLORS)(
    "%s: has --document-%s, its tint and the theme classes",
    (key) => {
      expect(light.has(`--document-${key}`)).toBe(true);
      expect(light.has(`--document-${key}-tint`)).toBe(true);
      expect(globals).toContain(`--color-document-${key}: var(`);
      expect(globals).toContain(`--color-document-${key}-tint: var(`);
    },
  );
});

describe("print", () => {
  it("puts back the light value of every token `.dark` sets", () => {
    expect([...print.keys()].toSorted()).toEqual([...dark.keys()].toSorted());

    for (const [token, value] of print) {
      expect(value, token).toBe(light.get(token));
    }
  });

  it("gives paper the light --foreground and --background under .dark", () => {
    expect(print.get("--foreground")).toBe(light.get("--foreground"));
    expect(print.get("--background")).toBe(light.get("--background"));
    expect(getContrast(print, "foreground", "background")).toBeGreaterThan(15);
  });
});
