// Which documents GET /documents lists (ADR-0008; ADR-0011, decision 4;
// ADR-0013, decision 1): the caller's own and shared active documents (the
// default), the active documents shared with the caller, the caller's
// archived documents and the caller's documents in Trash.
const DocumentListScope = {
  OWNED: "owned",
  SHARED: "shared",
  ARCHIVED: "archived",
  TRASHED: "trashed",
} as const;

export { DocumentListScope };
