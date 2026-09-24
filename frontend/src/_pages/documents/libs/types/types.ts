import {
  type PINNED_DOCUMENTS,
  type RECENT_DOCUMENTS,
} from "../constants/constants";

// Every type here is read off the static data, so the data stays the one
// place to edit until documents come from the backend.
type PinnedDocument = (typeof PINNED_DOCUMENTS)[number];
type RecentDocument = (typeof RECENT_DOCUMENTS)[number];
type Collaborator = (PinnedDocument | RecentDocument)["collaborators"][number];
type PinnedDocumentStatus = NonNullable<PinnedDocument["status"]>;

export {
  type Collaborator,
  type PinnedDocument,
  type PinnedDocumentStatus,
  type RecentDocument,
};
