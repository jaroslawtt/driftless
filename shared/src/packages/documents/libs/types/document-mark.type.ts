import { type HighlightColor } from "../constants/constants";

// A mark as it is stored: a link keeps only its checked href; target and rel
// are the editor's fixed values and are not stored (ADR-0007, decision 4).
// A highlight keeps its palette key, never a colour (ADR-0009, decision 4).
// Code in a line of text is stored alone on its text: no other mark next
// to it, as in the editor.
type DocumentMark =
  | { attrs: { color: HighlightColor }; type: "highlight" }
  | { attrs: { href: string }; type: "link" }
  | { type: "bold" | "code" | "italic" | "strike" | "underline" };

export { type DocumentMark };
