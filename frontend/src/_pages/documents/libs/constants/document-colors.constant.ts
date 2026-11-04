// The palette of a document's colour (ADR-0015, decision 4): the Recent
// strip's tile takes one of these keys by the document's id. The colours
// are the theme tokens --document-<key> and --document-<key>-tint in
// globals.css. The same eight keys as the presence palette, but their own
// list: presence colours a person, this colours a document, and the two may
// part.
const DOCUMENT_COLORS = [
  "blue",
  "green",
  "purple",
  "red",
  "orange",
  "teal",
  "pink",
  "indigo",
] as const;

type DocumentColor = (typeof DOCUMENT_COLORS)[number];

export { DOCUMENT_COLORS, type DocumentColor };
