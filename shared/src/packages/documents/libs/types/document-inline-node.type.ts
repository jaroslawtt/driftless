import { type DocumentMark } from "./document-mark.type";

// Text and line breaks, the only inline nodes the editor has. `marks` is left
// out rather than empty.
type DocumentInlineNode =
  | { marks?: DocumentMark[]; text: string; type: "text" }
  | { marks?: DocumentMark[]; type: "hardBreak" };

export { type DocumentInlineNode };
