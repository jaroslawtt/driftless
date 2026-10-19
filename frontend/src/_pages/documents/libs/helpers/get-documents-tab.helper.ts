import { DocumentListScope } from "@shared/index";
import { type DocumentsTab } from "../types/types";

const TABS: ReadonlySet<string> = new Set(Object.values(DocumentListScope));

const isDocumentsTab = (value: string): value is DocumentsTab => {
  return TABS.has(value);
};

// Reads the `tab` search parameter: `shared`, `archived` and `trashed` are
// their lists; a missing, unknown or repeated value (`?tab=a&tab=b` arrives
// as an array) is the user's own documents, so a hand-edited URL still
// opens the screen.
const getDocumentsTab = (
  value: string | string[] | undefined,
): DocumentsTab => {
  return typeof value === "string" && isDocumentsTab(value)
    ? value
    : DocumentListScope.OWNED;
};

export { getDocumentsTab };
