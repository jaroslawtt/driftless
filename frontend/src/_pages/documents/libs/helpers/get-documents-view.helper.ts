import { DOCUMENTS_VIEWS } from "../constants/constants";
import { type DocumentsView } from "../types/types";

const DEFAULT_VIEW = DOCUMENTS_VIEWS[0];

const isDocumentsView = (value: unknown): value is DocumentsView => {
  return DOCUMENTS_VIEWS.some((view) => view === value);
};

// Reads the `view` search parameter. A missing, unknown or repeated value
// (`?view=a&view=b` arrives as an array) falls back to the card view, so a
// hand-edited URL still opens the screen.
const getDocumentsView = (
  value: string | string[] | undefined,
): DocumentsView => {
  return isDocumentsView(value) ? value : DEFAULT_VIEW;
};

export { getDocumentsView };
