import { DocumentListScope } from "@shared/index";
import { DOCUMENTS_TABS } from "../constants/constants";
import { type DocumentsTab } from "../types/types";

const TABS: ReadonlySet<string> = new Set(DOCUMENTS_TABS);

const isDocumentsTab = (value: string): value is DocumentsTab => {
  return TABS.has(value);
};

// Reads the `tab` search parameter: `archived` and `trashed` are their
// lists; a missing, unknown or repeated value (`?tab=a&tab=b` arrives as an
// array) is "All documents", so a hand-edited URL still opens the screen.
// So is `shared`, the old "Shared with me" tab, without a redirect: "All
// documents" lists the shared documents too (ADR-0013, decision 3).
const getDocumentsTab = (
  value: string | string[] | undefined,
): DocumentsTab => {
  return typeof value === "string" && isDocumentsTab(value)
    ? value
    : DocumentListScope.OWNED;
};

export { getDocumentsTab };
