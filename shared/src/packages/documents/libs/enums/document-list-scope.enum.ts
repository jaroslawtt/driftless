// Which documents GET /documents lists: the caller's own (the default) or
// those shared with the caller (ADR-0008).
const DocumentListScope = {
  OWNED: "owned",
  SHARED: "shared",
} as const;

export { DocumentListScope };
