// The `sort` of GET /documents (ADR-0012, decision 3): a key and a
// direction in one value. `id` follows each key in the same direction.
// `deleted-*` orders by `trashed_at` and is allowed only on Trash.
const DocumentListSort = {
  EDITED_DESC: "edited-desc",
  EDITED_ASC: "edited-asc",
  CREATED_DESC: "created-desc",
  CREATED_ASC: "created-asc",
  TITLE_ASC: "title-asc",
  TITLE_DESC: "title-desc",
  DELETED_DESC: "deleted-desc",
  DELETED_ASC: "deleted-asc",
} as const;

export { DocumentListSort };
