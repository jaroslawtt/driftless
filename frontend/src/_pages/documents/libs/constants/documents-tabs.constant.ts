import { DocumentListScope } from "@shared/index";

// The tabs of the Documents screen, as the `tab` search parameter spells
// them; each is the `scope` of GET /documents it lists. "All documents"
// (`all`) holds the user's own and shared active documents (ADR-0013,
// decisions 1 and 8), so there is no "Shared with me" tab (decision 3).
const DOCUMENTS_TABS = [
  DocumentListScope.ALL,
  DocumentListScope.ARCHIVED,
  DocumentListScope.TRASHED,
] as const;

export { DOCUMENTS_TABS };
