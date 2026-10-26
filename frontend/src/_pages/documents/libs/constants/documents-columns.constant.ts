import { DocumentListScope } from "@shared/index";
import { type DocumentsColumn, type DocumentsTab } from "../types/types";

// The table's columns a user may hide with Columns (ADR-0012, decision 7),
// in the table's order, as the `documents-hidden-columns` cookie names them.
// `edited` is the dated column: "Last edited", on Trash "Deleted". "Name",
// the row selection and the row's "…" menu are always shown, so they have
// no name here.
const DOCUMENTS_COLUMNS = [
  "owner",
  "versions",
  "created",
  "edited",
] as const;

// Hidden without a cookie, or with one that does not read: "Created" only,
// so the table looks as it did before Columns.
const DOCUMENTS_DEFAULT_HIDDEN_COLUMNS = [
  "created",
] as const satisfies readonly DocumentsColumn[];

const DOCUMENTS_HIDDEN_COLUMNS_COOKIE = "documents-hidden-columns";

type TabColumn = { column: DocumentsColumn; label: string };

const OWNER = { column: "owner", label: "Owner" } as const;
const VERSIONS = { column: "versions", label: "Versions" } as const;
const CREATED = { column: "created", label: "Created" } as const;
const LAST_EDITED = { column: "edited", label: "Last edited" } as const;

// The columns each tab's table has and Columns offers, with their
// headings: "Deleted" in place of "Last edited" on Trash. "Owner" (whose
// document a row is: "You", or who shared it and the user's role; ADR-0013,
// decision 4) only on "All documents": the archive and Trash hold only the
// user's own documents. One choice covers every tab.
const DOCUMENTS_TAB_COLUMNS = {
  [DocumentListScope.OWNED]: [OWNER, VERSIONS, CREATED, LAST_EDITED],
  [DocumentListScope.ARCHIVED]: [VERSIONS, CREATED, LAST_EDITED],
  [DocumentListScope.TRASHED]: [
    VERSIONS,
    CREATED,
    { column: "edited", label: "Deleted" },
  ],
} as const satisfies Record<DocumentsTab, readonly TabColumn[]>;

export {
  DOCUMENTS_COLUMNS,
  DOCUMENTS_DEFAULT_HIDDEN_COLUMNS,
  DOCUMENTS_HIDDEN_COLUMNS_COOKIE,
  DOCUMENTS_TAB_COLUMNS,
};
