import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DOCUMENT_COLORS } from "./constants";

const globals = readFileSync(
  path.resolve(__dirname, "../../../../app/globals.css"),
  "utf8",
);

// The value of a `--name: #rrggbb;` line of globals.css.
const getHex = (name: string): string => {
  const match = new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6});`).exec(globals);

  if (!match?.[1]) {
    throw new Error(`${name} is not a #rrggbb colour in globals.css`);
  }

  return match[1];
};

// WCAG 2 relative luminance in sRGB.
const getLuminance = (hex: string): number => {
  const [red = 0, green = 0, blue = 0] = [1, 3, 5].map((start) => {
    const value = Number.parseInt(hex.slice(start, start + 2), 16) / 255;

    return value <= 0.039_28 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });

  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
};

const getContrast = (first: string, second: string): number => {
  const [lighter = 0, darker = 0] = [
    getLuminance(first),
    getLuminance(second),
  ].toSorted((left, right) => right - left);

  return (lighter + 0.05) / (darker + 0.05);
};

describe("токены цветов документа", () => {
  it.each(DOCUMENT_COLORS)(
    "%s: есть --document-%s, --document-%s-tint и классы темы",
    (key) => {
      expect(globals).toContain(`--document-${key}:`);
      expect(globals).toContain(`--document-${key}-tint:`);
      expect(globals).toContain(`--color-document-${key}: var(`);
      expect(globals).toContain(`--color-document-${key}-tint: var(`);
    },
  );

  it.each(DOCUMENT_COLORS)(
    "%s: буква на своём тоне — контраст не ниже 4.5:1 (WCAG 2, текст)",
    (key) => {
      const contrast = getContrast(
        getHex(`--document-${key}`),
        getHex(`--document-${key}-tint`),
      );

      expect(contrast).toBeGreaterThanOrEqual(4.5);
    },
  );

  it("цифры в комментарии у токенов — те, что дают значения", () => {
    const figures = {
      orange: 4.52,
      green: 4.57,
      teal: 4.86,
      pink: 5.14,
      red: 5.3,
      blue: 5.49,
      purple: 5.92,
      indigo: 6.41,
    };

    for (const [key, figure] of Object.entries(figures)) {
      expect(
        getContrast(
          getHex(`--document-${key}`),
          getHex(`--document-${key}-tint`),
        ),
      ).toBeCloseTo(figure, 2);
    }
  });
});
