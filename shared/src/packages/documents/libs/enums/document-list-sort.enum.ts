// The `sort` of GET /documents (ADR-0012, decision 3): a key and a
// direction in one value. `id` follows each key in the same direction.
// `deleted-*` orders by `trashed_at` and is allowed only on Trash;
// `relevance-desc` ranks the full-text match of `q` and is allowed only with
// `q` (ADR-0018, decision 5), and only as an explicit order.
const DocumentListSort = {
  EDITED_DESC: "edited-desc",
  EDITED_ASC: "edited-asc",
  CREATED_DESC: "created-desc",
  CREATED_ASC: "created-asc",
  TITLE_ASC: "title-asc",
  TITLE_DESC: "title-desc",
  DELETED_DESC: "deleted-desc",
  DELETED_ASC: "deleted-asc",
  RELEVANCE_DESC: "relevance-desc",
} as const;

export { DocumentListSort };
