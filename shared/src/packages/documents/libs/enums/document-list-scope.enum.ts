// Which documents GET /documents lists (ADR-0011, decision 4; ADR-0013,
// decisions 1 and 8): the caller's own and shared active documents (the
// default), the caller's archived documents and the caller's documents in
// Trash.
const DocumentListScope = {
  ALL: "all",
  ARCHIVED: "archived",
  TRASHED: "trashed",
} as const;

export { DocumentListScope };
