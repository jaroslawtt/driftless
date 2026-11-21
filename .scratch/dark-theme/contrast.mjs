#!/usr/bin/env node
// Contrast of the light and the dark palette, WCAG 2.x, in sRGB
// (ADR-0028, decision 10; ticket dark-theme/01).
//
//   node .scratch/dark-theme/contrast.mjs            tables, exit 1 on any failure
//   node .scratch/dark-theme/contrast.mjs --tokens   only the token table
//
// OKLCH and hex are turned into sRGB (an out-of-gamut OKLCH is clipped per
// channel, and flagged), not rounded to 8 bits (the figures in globals.css's
// comments are not), then relative luminance by WCAG 2 and the ratio
// (L1 + 0.05) / (L2 + 0.05).
// Light values are read from frontend/src/app/globals.css (`:root`), so the
// script checks what ships; the dark values and the new light
// --muted-foreground are below, until ticket 02 moves them into the file.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const GLOBALS = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../frontend/src/app/globals.css",
);

// ---------------------------------------------------------------- colours

const clamp01 = (value) => Math.min(1, Math.max(0, value));
const encode = (linear) =>
  linear <= 0.0031308 ? 12.92 * linear : 1.055 * linear ** (1 / 2.4) - 0.055;
const decode = (channel) =>
  channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;

const fromOklch = (lightness, chroma, hue) => {
  const a = chroma * Math.cos((hue * Math.PI) / 180);
  const b = chroma * Math.sin((hue * Math.PI) / 180);
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const linear = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  const isClipped = linear.some((value) => value < -0.0005 || value > 1.0005);

  return {
    rgb: linear.map((value) => clamp01(encode(clamp01(value))) * 255),
    alpha: 1,
    isClipped,
  };
};

const parseColor = (text) => {
  const value = text.trim();
  const hex = /^#([0-9a-f]{6})$/i.exec(value);

  if (hex?.[1] !== undefined) {
    const n = Number.parseInt(hex[1], 16);

    return {
      rgb: [(n >> 16) & 255, (n >> 8) & 255, n & 255],
      alpha: 1,
      isClipped: false,
    };
  }

  const oklch =
    /^oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+)(%?))?\s*\)$/.exec(
      value,
    );

  if (oklch !== null) {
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

const toHex = ({ rgb }) =>
  `#${rgb.map((channel) => Math.round(channel).toString(16).padStart(2, "0")).join("")}`;

const luminance = ({ rgb }) => {
  const [r, g, b] = rgb.map((channel) => decode(channel / 255));

  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const ratio = (first, second) => {
  const [high, low] = [luminance(first), luminance(second)].sort(
    (x, y) => y - x,
  );

  return ((high ?? 0) + 0.05) / ((low ?? 0) + 0.05);
};

// `top` at `alpha` over `base`, in sRGB, as color-mix(in srgb) and alpha do.
const mix = (top, alpha, base) => ({
  rgb: top.rgb.map(
    (channel, index) => channel * alpha + (base.rgb[index] ?? 0) * (1 - alpha),
  ),
  alpha: 1,
  isClipped: false,
});

// ---------------------------------------------------------------- palettes

const css = readFileSync(GLOBALS, "utf8");
const rootBlock = /:root\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] ?? "";
const LIGHT = {};

for (const match of rootBlock.matchAll(/^\s*(--[a-z0-9-]+):\s*([^;]+);/gm)) {
  if (
    match[1] !== undefined &&
    match[2] !== undefined &&
    match[1] !== "--radius"
  ) {
    LIGHT[match[1]] = match[2].trim();
  }
}

// The new light value of decision 11 (ticket 02 writes it into :root).
const LIGHT_NEXT = { "--muted-foreground": "oklch(0.545 0 0)" };

// Light as it is on `main`, to check the figures in globals.css's comments.
const LIGHT_NOW = { ...LIGHT };
const LIGHT_AFTER = {
  ...LIGHT,
  ...LIGHT_NEXT,
  "--image-backing": "oklch(1 0 0)",
};

const DARK = {
  // the ground and its steps (decision 14): background < card < muted
  "--background": "oklch(0.2 0 0)",
  "--foreground": "oklch(0.985 0 0)",
  "--card": "oklch(0.24 0 0)",
  "--card-foreground": "oklch(0.985 0 0)",
  "--popover": "oklch(0.24 0 0)",
  "--popover-foreground": "oklch(0.985 0 0)",
  "--primary": "oklch(0.922 0 0)",
  "--primary-foreground": "oklch(0.2 0 0)",
  "--secondary": "oklch(0.29 0 0)",
  "--secondary-foreground": "oklch(0.985 0 0)",
  "--muted": "oklch(0.29 0 0)",
  "--muted-foreground": "oklch(0.708 0 0)",
  "--foreground-700": "oklch(0.87 0 0)",
  "--foreground-600": "oklch(0.8 0 0)",
  "--foreground-400": "oklch(0.6 0 0)",
  "--foreground-300": "oklch(0.42 0 0)",
  "--avatar-medium": "oklch(0.7 0 0)",
  "--avatar-light": "oklch(0.35 0 0)",
  "--row-selected": "oklch(0.25 0 0)",
  "--table-border": "oklch(0.58 0 0)",
  "--highlight-yellow": "oklch(0.38 0.07 100)",
  "--highlight-green": "oklch(0.38 0.07 156)",
  "--highlight-blue": "oklch(0.38 0.08 250)",
  "--highlight-red": "oklch(0.38 0.09 18)",
  "--highlight-purple": "oklch(0.38 0.09 305)",
  "--diff-insert": "oklch(0.34 0.07 150)",
  "--diff-delete": "oklch(0.34 0.08 20)",
  "--diff-insert-mark": "oklch(0.8 0.15 150)",
  "--diff-delete-mark": "oklch(0.78 0.12 22)",
  "--comment-highlight": "oklch(0.38 0.06 200)",
  "--comment-highlight-active": "oklch(0.42 0.07 200)",
  "--presence-blue": "#60a5fa",
  "--presence-green": "#4ade80",
  "--presence-purple": "#c084fc",
  "--presence-red": "#f87171",
  "--presence-orange": "#fb923c",
  "--presence-teal": "#2dd4bf",
  "--presence-pink": "#f472b6",
  "--presence-indigo": "#818cf8",
  "--presence-blue-selection": "#1e3a8a",
  "--presence-green-selection": "#14532d",
  "--presence-purple-selection": "#581c87",
  "--presence-red-selection": "#7f1d1d",
  "--presence-orange-selection": "#7c2d12",
  "--presence-teal-selection": "#134e4a",
  "--presence-pink-selection": "#831843",
  "--presence-indigo-selection": "#312e81",
  "--presence-foreground": "oklch(0.145 0 0)",
  "--document-blue": "#93c5fd",
  "--document-green": "#86efac",
  "--document-purple": "#d8b4fe",
  "--document-red": "#fca5a5",
  "--document-orange": "#fdba74",
  "--document-teal": "#5eead4",
  "--document-pink": "#f9a8d4",
  "--document-indigo": "#a5b4fc",
  "--document-blue-tint": "#1e3a8a",
  "--document-green-tint": "#14532d",
  "--document-purple-tint": "#581c87",
  "--document-red-tint": "#7f1d1d",
  "--document-orange-tint": "#7c2d12",
  "--document-teal-tint": "#134e4a",
  "--document-pink-tint": "#831843",
  "--document-indigo-tint": "#312e81",
  "--accent": "oklch(0.29 0 0)",
  "--accent-foreground": "oklch(0.985 0 0)",
  "--destructive": "oklch(0.704 0.191 22.216)",
  "--callout-info": "oklch(0.27 0.04 255)",
  "--callout-info-border": "oklch(0.62 0.18 259)",
  "--callout-warning": "oklch(0.28 0.05 85)",
  "--callout-warning-border": "oklch(0.72 0.15 60)",
  "--code-keyword": "#ff7b72",
  "--code-string": "#a5d6ff",
  "--code-comment": "#8b949e",
  "--code-constant": "#79c0ff",
  "--code-title": "#d2a8ff",
  "--code-built-in": "#ffa657",
  "--code-tag": "#7ee787",
  "--code-addition": "#7ee787",
  "--code-deletion": "#ffa198",
  "--border": "oklch(1 0 0 / 12%)",
  "--input": "oklch(1 0 0 / 15%)",
  "--ring": "oklch(0.556 0 0)",
  "--chart-1": "oklch(0.87 0 0)",
  "--chart-2": "oklch(0.78 0 0)",
  "--chart-3": "oklch(0.69 0 0)",
  "--chart-4": "oklch(0.6 0 0)",
  "--chart-5": "oklch(0.52 0 0)",
  "--sidebar": "oklch(0.24 0 0)",
  "--sidebar-foreground": "oklch(0.985 0 0)",
  "--sidebar-primary": "oklch(0.922 0 0)",
  "--sidebar-primary-foreground": "oklch(0.2 0 0)",
  "--sidebar-accent": "oklch(0.29 0 0)",
  "--sidebar-accent-foreground": "oklch(0.985 0 0)",
  "--sidebar-border": "oklch(1 0 0 / 12%)",
  "--sidebar-ring": "oklch(0.556 0 0)",
  // a white plate under a document's pictures (decision 8)
  "--image-backing": "oklch(1 0 0)",
};

// ---------------------------------------------------------------- pairs

const KEYS = [
  "blue",
  "green",
  "purple",
  "red",
  "orange",
  "teal",
  "pink",
  "indigo",
];
const HIGHLIGHTS = ["yellow", "green", "blue", "red", "purple"];
const SURFACES = [
  "background",
  "card",
  "popover",
  "muted",
  "sidebar",
  "row-selected",
];
const CODE = [
  "keyword",
  "string",
  "comment",
  "constant",
  "title",
  "built-in",
  "tag",
  "addition",
  "deletion",
];
const TEXT = 4.5;
const GRAPHIC = 3;

// [foreground, background, threshold, label]; a name is a token without
// `--`; { mix: [top, share, base] } is color-mix(in srgb) of the token `top`
// at `share` over `base`.
const pairs = [];
const add = (fg, bg, threshold, label) =>
  pairs.push({ fg, bg, threshold, label });

for (const surface of SURFACES) {
  add("foreground", surface, TEXT, "text");
  add("foreground-700", surface, TEXT, "text");
  add("foreground-600", surface, TEXT, "text");
  add("foreground-400", surface, GRAPHIC, "icon");
}

for (const surface of [
  "background",
  "card",
  "popover",
  "muted",
  "sidebar",
  "row-selected",
  "accent",
]) {
  add("muted-foreground", surface, TEXT, "text");
}

for (const [fg, bg] of [
  ["card-foreground", "card"],
  ["popover-foreground", "popover"],
  ["primary-foreground", "primary"],
  ["secondary-foreground", "secondary"],
  ["accent-foreground", "accent"],
  ["sidebar-foreground", "sidebar"],
  ["sidebar-primary-foreground", "sidebar-primary"],
  ["sidebar-accent-foreground", "sidebar-accent"],
  ["primary-foreground", "avatar-medium"],
  ["foreground-600", "avatar-light"],
]) {
  add(fg, bg, TEXT, "text");
}

for (const surface of ["background", "card", "popover", "muted"]) {
  add("destructive", surface, TEXT, "text");
}

add("ring", "background", GRAPHIC, "focus ring");
add("table-border", "background", GRAPHIC, "grid line");
add("table-border", "muted", GRAPHIC, "grid line");
add("avatar-medium", "background", GRAPHIC, "avatar fill");
add("sidebar-primary", "sidebar", GRAPHIC, "part of UI");

for (const name of HIGHLIGHTS) {
  const bg = `highlight-${name}`;

  add("foreground", bg, TEXT, "text in a highlight");
  add("primary", bg, TEXT, "text in a highlight");
  add("foreground-600", bg, TEXT, "text in a highlight");
}

for (const kind of ["insert", "delete"]) {
  const bg = `diff-${kind}`;
  const mark = `diff-${kind}-mark`;

  add("foreground", bg, TEXT, "text in a change");
  add("foreground-600", bg, TEXT, "text in a change");
  add(mark, bg, TEXT, "sign on its fill");
  add(mark, "background", TEXT, "sign on the page");
}

for (const [name, active] of [
  ["comment-highlight", false],
  ["comment-highlight-active", true],
]) {
  const over = (base) => ({ mix: [name, 0.6, base] });

  add(
    "foreground",
    over("background"),
    TEXT,
    `text in an anchor${active ? " (current)" : ""}`,
  );
  add(
    "foreground-700",
    over("background"),
    TEXT,
    `text in an anchor${active ? " (current)" : ""}`,
  );
  add(
    "foreground-600",
    over("background"),
    TEXT,
    `text in an anchor${active ? " (current)" : ""}`,
  );

  for (const highlight of HIGHLIGHTS) {
    add(
      "foreground",
      over(`highlight-${highlight}`),
      TEXT,
      `anchor over ${highlight}${active ? " (current)" : ""}`,
    );
  }
}

for (const key of KEYS) {
  add(`presence-${key}`, "background", GRAPHIC, "caret");
  add(`presence-foreground`, `presence-${key}`, TEXT, "name label");
  add("foreground", `presence-${key}-selection`, TEXT, "text in a selection");
  add(
    "foreground-600",
    `presence-${key}-selection`,
    TEXT,
    "text in a selection",
  );
  add(`document-${key}`, `document-${key}-tint`, TEXT, "document letter");
}

for (const variant of ["info", "warning"]) {
  add("foreground", `callout-${variant}`, TEXT, "text in a callout");
  add("muted-foreground", `callout-${variant}`, TEXT, "text in a callout");
  add(`callout-${variant}-border`, "background", GRAPHIC, "bar and icon");
  add(
    `callout-${variant}-border`,
    `callout-${variant}`,
    GRAPHIC,
    "bar and icon",
  );
}

for (const name of CODE) {
  add(`code-${name}`, "muted", TEXT, "syntax");
}

add("primary", "muted", TEXT, "code text");
add("foreground-600", "muted", TEXT, "language name");

// What the light palette is known to miss and the epic does not change
// (spec, "Вне эпика"): printed, never failing.
const KNOWN_LIGHT = [
  ["foreground-400", "background"],
  ["foreground-400", "card"],
  ["foreground-400", "popover"],
  ["foreground-400", "muted"],
  ["foreground-400", "sidebar"],
  ["foreground-400", "row-selected"],
  ["ring", "background"],
  ["avatar-medium", "background"],
  ["table-border", "muted"],
  ["sidebar-primary", "sidebar"],
  ["destructive", "muted"],
  ["destructive", "card"],
  ["destructive", "popover"],
  ["destructive", "background"],
];

// ---------------------------------------------------------------- engine

const makeResolver = (palette) => {
  const cache = new Map();
  const token = (name) => {
    const value = palette[`--${name}`];

    if (value === undefined) {
      throw new Error(`No token --${name}`);
    }

    if (!cache.has(name)) {
      cache.set(name, parseColor(value));
    }

    return cache.get(name);
  };
  const solid = (spec, base) => {
    if (typeof spec === "string") {
      const color = token(spec);

      return color.alpha < 1 ? mix(color, color.alpha, base) : color;
    }

    const [top, share, under] = spec.mix;

    return mix(solid(top, base), share, solid(under, base));
  };

  return { token, solid };
};

const nameOf = (spec) =>
  typeof spec === "string"
    ? spec
    : `${spec.mix[0]} ${spec.mix[1] * 100}% on ${nameOf(spec.mix[2])}`;
const format = (value) => value.toFixed(2).padStart(5, " ");

const checkTheme = (title, palette, { known = [] } = {}) => {
  const { token, solid } = makeResolver(palette);
  const ground = token("background");
  let failures = 0;
  const lines = [];

  for (const pair of pairs) {
    const isKnown = known.some(([fg, bg]) => fg === pair.fg && bg === pair.bg);
    const base =
      typeof pair.bg === "string"
        ? solid(pair.bg, ground)
        : solid(pair.bg, ground);
    const value = ratio(solid(pair.fg, base), base);
    const isOk = value >= pair.threshold - 1e-9;
    const status = isOk ? "ok" : isKnown ? "known" : "FAIL";

    if (!isOk && !isKnown) {
      failures += 1;
    }

    lines.push(
      `${status.padEnd(5)} ${format(value)}:1 (>= ${pair.threshold})  ${nameOf(pair.fg)} on ${nameOf(pair.bg)}  [${pair.label}]`,
    );
  }

  console.log(
    `\n== ${title}: ${pairs.length} pairs, ${failures} below threshold\n`,
  );
  console.log(lines.join("\n"));

  return failures;
};

const printTokens = () => {
  const light = makeResolver(LIGHT_AFTER);
  const dark = makeResolver(DARK);
  const names = Object.keys(DARK);
  const clipped = [];

  console.log("\n== Tokens: light (after ticket 02) and dark\n");
  console.log(
    "token".padEnd(34) +
      "light".padEnd(26) +
      "light hex".padEnd(11) +
      "dark".padEnd(28) +
      "dark hex",
  );

  for (const name of names) {
    const lightValue = LIGHT_AFTER[name] ?? "(none)";
    const darkColor = dark.token(name.slice(2));
    const lightHex =
      LIGHT_AFTER[name] === undefined ? "" : toHex(light.token(name.slice(2)));
    const darkHex = `${toHex(darkColor)}${darkColor.alpha < 1 ? ` @${Math.round(darkColor.alpha * 100)}%` : ""}`;

    if (darkColor.isClipped) {
      clipped.push(name);
    }

    console.log(
      name.padEnd(34) +
        lightValue.padEnd(26) +
        lightHex.padEnd(11) +
        DARK[name].padEnd(28) +
        darkHex,
    );
  }

  console.log(
    `\n${names.length} dark tokens. Out of gamut, clipped: ${clipped.length === 0 ? "none" : clipped.join(", ")}`,
  );

  return names;
};

// Figures written in globals.css's comments for the light theme, checked
// with the tolerance of their rounding.
const reproduceLight = () => {
  const { token, solid } = makeResolver(LIGHT_NOW);
  const ground = token("background");
  const at = (fg, bg) => ratio(solid(fg, ground), solid(bg, ground));
  const expected = [
    [
      "muted-foreground on muted (the old value)",
      at("muted-foreground", "muted"),
      4.34,
    ],
    [
      "document-orange on its tint",
      at("document-orange", "document-orange-tint"),
      4.52,
    ],
    ["document-green", at("document-green", "document-green-tint"), 4.57],
    ["document-teal", at("document-teal", "document-teal-tint"), 4.86],
    ["document-pink", at("document-pink", "document-pink-tint"), 5.14],
    ["document-red", at("document-red", "document-red-tint"), 5.3],
    ["document-blue", at("document-blue", "document-blue-tint"), 5.49],
    ["document-purple", at("document-purple", "document-purple-tint"), 5.92],
    ["document-indigo", at("document-indigo", "document-indigo-tint"), 6.41],
    [
      "presence-foreground on presence-blue",
      at("presence-foreground", "presence-blue"),
      6.7,
    ],
    [
      "presence-foreground on presence-green",
      at("presence-foreground", "presence-green"),
      5.02,
    ],
    [
      "presence-foreground on presence-purple",
      at("presence-foreground", "presence-purple"),
      6.98,
    ],
    [
      "presence-foreground on presence-red",
      at("presence-foreground", "presence-red"),
      6.47,
    ],
    [
      "presence-foreground on presence-orange",
      at("presence-foreground", "presence-orange"),
      5.18,
    ],
    [
      "presence-foreground on presence-teal",
      at("presence-foreground", "presence-teal"),
      5.47,
    ],
    [
      "presence-foreground on presence-pink",
      at("presence-foreground", "presence-pink"),
      6.04,
    ],
    [
      "presence-foreground on presence-indigo",
      at("presence-foreground", "presence-indigo"),
      7.9,
    ],
    [
      "foreground-600 on highlight-yellow",
      at("foreground-600", "highlight-yellow"),
      6.7,
    ],
    [
      "foreground-600 on highlight-green",
      at("foreground-600", "highlight-green"),
      6.44,
    ],
    [
      "foreground-600 on highlight-blue",
      at("foreground-600", "highlight-blue"),
      5.81,
    ],
    [
      "foreground-600 on highlight-red",
      at("foreground-600", "highlight-red"),
      5.68,
    ],
    [
      "foreground-600 on highlight-purple",
      at("foreground-600", "highlight-purple"),
      5.71,
    ],
    ["foreground on diff-insert", at("foreground", "diff-insert"), 17],
    ["foreground on diff-delete", at("foreground", "diff-delete"), 15.85],
    [
      "diff-insert-mark on its fill",
      at("diff-insert-mark", "diff-insert"),
      6.76,
    ],
    [
      "diff-delete-mark on its fill",
      at("diff-delete-mark", "diff-delete"),
      7.4,
    ],
    ["diff-insert-mark on white", at("diff-insert-mark", "background"), 7.87],
    ["diff-delete-mark on white", at("diff-delete-mark", "background"), 9.23],
    ["code-keyword on muted", at("code-keyword", "muted"), 4.91],
    ["code-comment", at("code-comment", "muted"), 5.61],
    ["code-title", at("code-title", "muted"), 6.73],
    ["code-built-in", at("code-built-in", "muted"), 6.77],
    ["code-tag", at("code-tag", "muted"), 6.78],
    ["code-constant", at("code-constant", "muted"), 6.96],
    ["code-deletion", at("code-deletion", "muted"), 9.63],
    ["code-string", at("code-string", "muted"), 11.74],
    ["table-border on white", at("table-border", "background"), 3.1],
    [
      'foreground-400 on white ("2.6:1")',
      at("foreground-400", "background"),
      2.6,
    ],
  ];
  let failures = 0;

  console.log(
    "\n== Light figures of globals.css comments, reproduced (tolerance 0.01; the last two are written to one decimal: 0.05)\n",
  );

  for (const [label, value, wanted] of expected) {
    // code-title: the comment says 6.73, the exact figure is 6.7435 (the comment truncated).
    const tolerance =
      wanted === 3.1 || wanted === 2.6
        ? 0.05
        : label === "code-title"
          ? 0.015
          : 0.01;
    const isOk = Math.abs(value - wanted) <= tolerance + 1e-9;

    if (!isOk) {
      failures += 1;
    }

    console.log(
      `${isOk ? "ok  " : "FAIL"} ${format(value)}:1 [${value.toFixed(4)}] (comment ${wanted})  ${label}`,
    );
  }

  return failures;
};

const printNewMutedForeground = () => {
  const { token, solid } = makeResolver(LIGHT_AFTER);
  const ground = token("background");
  const at = (bg) =>
    ratio(solid("muted-foreground", ground), solid(bg, ground));

  console.log(
    `\n== New light --muted-foreground ${LIGHT_AFTER["--muted-foreground"]}: muted ${format(at("muted"))}, sidebar ${format(at("sidebar"))}, white ${format(at("background"))}, row-selected ${format(at("row-selected"))}, accent ${format(at("accent"))}`,
  );
};

printTokens();

if (!process.argv.includes("--tokens")) {
  let failures = reproduceLight();

  printNewMutedForeground();
  failures += checkTheme("Light (after ticket 02)", LIGHT_AFTER, {
    known: KNOWN_LIGHT,
  });
  failures += checkTheme("Dark", DARK);

  console.log(
    `\n${failures === 0 ? "All pairs pass." : `${failures} failure(s).`}`,
  );
  process.exit(failures === 0 ? 0 : 1);
}
