import { DocumentListScope } from "@shared/index";
import { type DocumentsTab } from "../types/types";

// Reads the `tab` search parameter. Only `shared` lists the documents
// shared with the user; a missing, unknown or repeated value (`?tab=a&tab=b`
// arrives as an array) is the user's own documents, so a hand-edited URL
// still opens the screen.
const getDocumentsTab = (
  value: string | string[] | undefined,
): DocumentsTab => {
  return value === DocumentListScope.SHARED
    ? DocumentListScope.SHARED
    : DocumentListScope.OWNED;
};

export { getDocumentsTab };
