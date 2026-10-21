import { DocumentListScope } from "@shared/index";
import { type DocumentsTab } from "../types/types";

// The sidebar search's placeholder on each tab: the search looks in the tab
// on screen (ADR-0012, decision 6), and the field says where.
const DOCUMENTS_SEARCH_PLACEHOLDERS = {
  [DocumentListScope.OWNED]: "Search",
  [DocumentListScope.SHARED]: "Search shared",
  [DocumentListScope.ARCHIVED]: "Search archive",
  [DocumentListScope.TRASHED]: "Search Trash",
} as const satisfies Record<DocumentsTab, string>;

export { DOCUMENTS_SEARCH_PLACEHOLDERS };
