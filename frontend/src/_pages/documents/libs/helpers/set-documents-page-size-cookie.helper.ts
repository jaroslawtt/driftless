import { DOCUMENTS_PAGE_SIZE_COOKIE } from "../constants/constants";
import { type DocumentsPageSize } from "../types/types";
import { setDocumentsCookie } from "./set-documents-cookie.helper";

// Writes the "Rows per page" choice into the `documents-page-size` cookie,
// one for every tab: the page reads it on the server and asks for a table
// page of that size.
const setDocumentsPageSizeCookie = (pageSize: DocumentsPageSize): void => {
  setDocumentsCookie(DOCUMENTS_PAGE_SIZE_COOKIE, String(pageSize));
};

export { setDocumentsPageSizeCookie };
