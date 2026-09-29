// The highlight palette (ADR-0009, decision 4). A highlight mark stores one
// of these keys, never a colour: the colour is the theme token
// --highlight-<key> in the frontend's globals.css, so a new theme changes
// the tokens and no stored document.
const HIGHLIGHT_COLORS = ["yellow", "green", "blue", "red", "purple"] as const;

type HighlightColor = (typeof HIGHLIGHT_COLORS)[number];

export { HIGHLIGHT_COLORS, type HighlightColor };
