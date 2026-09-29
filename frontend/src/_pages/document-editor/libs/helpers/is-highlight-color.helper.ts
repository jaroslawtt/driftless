import { HIGHLIGHT_COLORS, type HighlightColor } from "@shared/index";

// A palette key the documents API stores for a highlight (ADR-0009).
const isHighlightColor = (value: unknown): value is HighlightColor => {
  return HIGHLIGHT_COLORS.some((color) => color === value);
};

export { isHighlightColor };
