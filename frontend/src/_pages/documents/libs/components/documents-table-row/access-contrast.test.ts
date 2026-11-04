import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const globals = readFileSync(
  path.resolve(__dirname, "../../../../../app/globals.css"),
  "utf8",
);

// The lightness of a grey `--name: oklch(L 0 0);` token of globals.css. A
// grey (zero chroma) oklch colour has the relative luminance L cubed, so no
// colour conversion is needed; a token with chroma would need one, and the
// test refuses it instead of guessing.
const getGreyLuminance = (name: string): number => {
  const match = new RegExp(`${name}:\\s*oklch\\(([0-9.]+) 0 0\\);`).exec(
    globals,
  );

  if (!match?.[1]) {
    throw new Error(`${name} is not a grey oklch(L 0 0) token in globals.css`);
  }

  return Number(match[1]) ** 3;
};

const getContrast = (first: number, second: number): number => {
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
};

// "Owner" in the table's "Access" column is `text-muted-foreground`, 12.5px:
// body text, so WCAG AA asks 4.5:1 on the page and on a selected row.
describe("Access: контраст «Owner» (muted-foreground, 12.5px)", () => {
  it.each(["--background", "--row-selected"])(
    "на %s не меньше 4.5:1",
    (background) => {
      expect(
        getContrast(
          getGreyLuminance("--muted-foreground"),
          getGreyLuminance(background),
        ),
      ).toBeGreaterThanOrEqual(4.5);
    },
  );
});
