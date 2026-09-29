import { type HighlightColor } from "../constants/constants";

// A mark as it is stored: a link keeps only its checked href; target and rel
// are the editor's fixed values and are not stored (ADR-0007, decision 4).
// A highlight keeps its palette key, never a colour (ADR-0009, decision 4).
type DocumentMark =
  | { attrs: { color: HighlightColor }; type: "highlight" }
  | { attrs: { href: string }; type: "link" }
  | { type: "bold" | "italic" | "strike" | "underline" };

export { type DocumentMark };
