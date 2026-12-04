import { DOCUMENTS_HIDDEN_COLUMNS_COOKIE } from "../constants/constants";
import { type DocumentsColumn } from "../types/types";
import { setDocumentsCookie } from "./set-documents-cookie.helper";

// Writes the Columns choice into the `documents-hidden-columns` cookie
// (ADR-0012, decision 7): the hidden names joined by commas, which the page
// reads on the server to draw the table without those columns.
const setHiddenDocumentColumnsCookie = (
  columns: readonly DocumentsColumn[],
): void => {
  setDocumentsCookie(DOCUMENTS_HIDDEN_COLUMNS_COOKIE, columns.join(","));
};

export { setHiddenDocumentColumnsCookie };
