import { type HighlightColor } from "@shared/index";

// The name and swatch of each highlight colour in the toolbar's palette.
// Class names are written out whole so Tailwind finds them; the colours are
// the --highlight-<key> tokens in globals.css.
const HIGHLIGHT_OPTIONS = {
  yellow: { label: "Yellow", swatchClass: "bg-highlight-yellow" },
  green: { label: "Green", swatchClass: "bg-highlight-green" },
  blue: { label: "Blue", swatchClass: "bg-highlight-blue" },
  red: { label: "Red", swatchClass: "bg-highlight-red" },
  purple: { label: "Purple", swatchClass: "bg-highlight-purple" },
} as const satisfies Record<
  HighlightColor,
  { label: string; swatchClass: string }
>;

export { HIGHLIGHT_OPTIONS };
