import { type DocumentListQueryDto } from "@shared/index";

// The filters of a list query (ADR-0012, decision 1), each absent when the
// query has none. `owner` only for the shared list.
type DocumentListFilters = Pick<
  DocumentListQueryDto,
  "edited" | "owner" | "q" | "title"
>;

export { type DocumentListFilters };
