import { DocumentListScope } from "@shared/index";
import { type DocumentsTab } from "../types/types";

// The heading of each tab of the Documents screen, and the name of its
// table: the sidebar item that opens it says the same.
const DOCUMENTS_TAB_TITLES = {
  [DocumentListScope.OWNED]: "All documents",
  [DocumentListScope.SHARED]: "Shared with me",
  [DocumentListScope.ARCHIVED]: "Archive",
  [DocumentListScope.TRASHED]: "Trash",
} as const satisfies Record<DocumentsTab, string>;

export { DOCUMENTS_TAB_TITLES };
