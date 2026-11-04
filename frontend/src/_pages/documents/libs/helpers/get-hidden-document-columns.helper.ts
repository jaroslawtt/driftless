import {
  DOCUMENTS_COLUMNS,
  DOCUMENTS_DEFAULT_HIDDEN_COLUMNS,
} from "../constants/constants";
import { type DocumentsColumn } from "../types/types";

const SEPARATOR = ",";

const isDocumentsColumn = (value: string): value is DocumentsColumn => {
  return DOCUMENTS_COLUMNS.some((column) => column === value);
};

// Reads the `documents-hidden-columns` cookie (ADR-0012, decision 7): the
// hidden columns' names joined by commas, in the table's order whatever
// the cookie's. No cookie, an unknown name, a name twice, spaces or an
// empty name read as the default (only "Created" hidden), the whole list
// and not the names that do read; an empty string hides nothing. A name the
// table no longer has is unknown too: `shared-by`, from before "Owner"
// (ADR-0013, decision 4), resets the rest of that choice once. `access`
// (ADR-0015, decision 5) is a known name; a cookie from before it has no
// such name and reads as it always did, "Access" shown.
const getHiddenDocumentColumns = (
  value: string | undefined,
): readonly DocumentsColumn[] => {
  if (value === undefined) {
    return DOCUMENTS_DEFAULT_HIDDEN_COLUMNS;
  }

  if (value === "") {
    return [];
  }

  const names = value.split(SEPARATOR);
  const columns = names.filter((name) => isDocumentsColumn(name));

  if (
    columns.length !== names.length ||
    new Set(columns).size !== names.length
  ) {
    return DOCUMENTS_DEFAULT_HIDDEN_COLUMNS;
  }

  return DOCUMENTS_COLUMNS.filter((column) => columns.includes(column));
};

export { getHiddenDocumentColumns };
