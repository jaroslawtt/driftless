import { DocumentListScope } from "@shared/index";
import { type DocumentAction, type DocumentsTab } from "../types/types";

// What a row's "…" menu and the selection bar offer on each tab, in that
// order (ADR-0011, decision 9). Every action takes the documents off the
// tab. Only the owner may take them: a member neither archives nor trashes
// another's document (the owner's decision of 2026-10-19), so they apply
// to the user's own rows only: a row of "All documents" shared with the
// user has no "…" menu and no checkbox (ADR-0013, decision 5). The backend
// still refuses another's id with 403.
const DOCUMENTS_TAB_ACTIONS = {
  [DocumentListScope.OWNED]: ["archive", "trash"],
  [DocumentListScope.ARCHIVED]: ["unarchive", "trash"],
  [DocumentListScope.TRASHED]: ["restore", "purge"],
} as const satisfies Record<DocumentsTab, readonly DocumentAction[]>;

export { DOCUMENTS_TAB_ACTIONS };
