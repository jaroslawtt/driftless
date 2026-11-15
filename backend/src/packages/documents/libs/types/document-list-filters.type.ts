import { type DocumentListQueryDto } from "@shared/index";

// The filters of a list query (ADR-0012, decision 1; the place, ADR-0020,
// decision 3), each absent when the
// query has none.
type DocumentListFilters = Pick<
  DocumentListQueryDto,
  "edited" | "folder" | "q" | "space" | "title"
>;

export { type DocumentListFilters };
