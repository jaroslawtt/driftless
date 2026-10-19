import { DocumentListScope } from "@shared/index";
import { type DocumentAction, type DocumentsTab } from "../types/types";

// What a row's "…" menu and the selection bar offer on each tab, in that
// order (ADR-0011, decision 9). Every action takes the documents off the
// tab. "Shared with me" offers none: a member neither archives nor trashes
// another's document (the owner's decision of 2026-10-19), so its rows
// have no "…" button.
const DOCUMENTS_TAB_ACTIONS = {
  [DocumentListScope.OWNED]: ["archive", "trash"],
  [DocumentListScope.ARCHIVED]: ["unarchive", "trash"],
  [DocumentListScope.TRASHED]: ["restore", "purge"],
  [DocumentListScope.SHARED]: [],
} as const satisfies Record<DocumentsTab, readonly DocumentAction[]>;

export { DOCUMENTS_TAB_ACTIONS };
