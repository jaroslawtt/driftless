import {
  DOCUMENTS_DEFAULT_PAGE_SIZE,
  DOCUMENTS_PAGE_SIZES,
} from "../constants/constants";
import { type DocumentsPageSize } from "../types/types";

// Reads the `documents-page-size` cookie: one of the "Rows per page"
// options written as digits (`10`, `25`, `50`). No cookie, or anything
// else — another number, a sign, spaces, a leading zero — is the default
// page, so a stale or hand-edited cookie still opens the table.
const getDocumentsPageSize = (value: string | undefined): DocumentsPageSize => {
  return (
    DOCUMENTS_PAGE_SIZES.find((pageSize) => String(pageSize) === value) ??
    DOCUMENTS_DEFAULT_PAGE_SIZE
  );
};

export { getDocumentsPageSize };
