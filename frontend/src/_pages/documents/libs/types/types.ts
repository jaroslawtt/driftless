import {
  type DOCUMENTS_VIEWS,
  type PINNED_DOCUMENTS,
  type RECENT_DOCUMENTS,
  type TABLE_DOCUMENTS,
} from "../constants/constants";

// Every type here is read off the static data, so the data stays the one
// place to edit until documents come from the backend.
type DocumentsView = (typeof DOCUMENTS_VIEWS)[number];
type PinnedDocument = (typeof PINNED_DOCUMENTS)[number];
type RecentDocument = (typeof RECENT_DOCUMENTS)[number];
type TableDocument = (typeof TABLE_DOCUMENTS)[number];
type Collaborator = (
  | PinnedDocument
  | RecentDocument
  | TableDocument
)["collaborators"][number];
// The "2 editing" / "Shared" label, on a pinned card and in a table row.
type PinnedDocumentStatus = NonNullable<
  PinnedDocument["status"] | TableDocument["status"]
>;

export {
  type Collaborator,
  type DocumentsView,
  type PinnedDocument,
  type PinnedDocumentStatus,
  type RecentDocument,
  type TableDocument,
};
