import {
  type DOCUMENTS_VIEWS,
  type PINNED_DOCUMENTS,
  type RECENT_DOCUMENTS,
  type TABLE_DOCUMENTS,
} from "../constants/constants";

// Every type here is read off the static data, so the data stays the one
// place to edit until documents come from the backend.
type DocumentsView = (typeof DOCUMENTS_VIEWS)[number];
// `href` stays `null | string`: no static row has a page today, but the
// card and the row still link the ones that will.
type PinnedDocument = Omit<(typeof PINNED_DOCUMENTS)[number], "href"> & {
  href: null | string;
};
type RecentDocument = (typeof RECENT_DOCUMENTS)[number];
type TableDocument = Omit<(typeof TABLE_DOCUMENTS)[number], "href"> & {
  href: null | string;
};
// The "2 editing" / "Shared" label, on a pinned card and in a table row.
type DocumentStatus = NonNullable<
  PinnedDocument["status"] | TableDocument["status"]
>;

export {
  type DocumentStatus,
  type DocumentsView,
  type PinnedDocument,
  type RecentDocument,
  type TableDocument,
};
