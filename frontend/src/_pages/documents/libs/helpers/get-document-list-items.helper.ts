import {
  DOCUMENT_TRASH_RETENTION_DAYS,
  type DocumentSharedSummaryDto,
  type DocumentSummaryDto,
} from "@shared/index";
import {
  type DocumentListItem,
  type DocumentListItemTrash,
} from "../types/types";
import {
  capitalize,
  getDocumentPath,
  getRelativeTimeLabel,
} from "~/libs/helpers/helpers";

const DAY = 24 * 60 * 60 * 1000;

const RELATIVE_DAYS = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

// When the purge deletes a document in Trash, counted like the editor's
// banner dates it (getTrashDeletionLabel): DOCUMENT_TRASH_RETENTION_DAYS
// after `trashedAt`, in UTC calendar days from today — "in 30 days" just
// after the move, "tomorrow", then "today" on the date the banner names.
// A deadline already past (the purge runs hourly, so it may come up to an
// hour late) still reads "today", never "1 day ago".
const getPurgeLabel = (trashedAt: string, now: Date): string => {
  const purgeAt =
    new Date(trashedAt).getTime() + DOCUMENT_TRASH_RETENTION_DAYS * DAY;
  const days = Math.floor(purgeAt / DAY) - Math.floor(now.getTime() / DAY);

  return `Deleted forever ${RELATIVE_DAYS.format(Math.max(0, days), "day")}`;
};

const getTrashLabels = (
  trashedAt: string | null,
  now: Date,
): DocumentListItemTrash => {
  if (trashedAt === null) {
    return null;
  }

  return {
    deletedLabel: `Deleted ${getRelativeTimeLabel(trashedAt, now)}`,
    purgeLabel: getPurgeLabel(trashedAt, now),
  };
};

const toDocumentListItem = (
  { id, title, excerpt, version, updatedAt, trashedAt }: DocumentSummaryDto,
  now: Date,
): DocumentListItem => ({
  id,
  title,
  excerpt,
  version,
  href: getDocumentPath(id),
  editedLabel: capitalize(getRelativeTimeLabel(updatedAt, now)),
  sharing: null,
  trash: getTrashLabels(trashedAt, now),
});

// The API's list items as the lists draw them, with labels from the moment
// the page is drawn. A document in Trash (`scope=trashed`) also gets when
// it was deleted and when it will be deleted forever.
const getDocumentListItems = (
  documents: readonly DocumentSummaryDto[],
  now: Date,
): DocumentListItem[] => {
  return documents.map((document) => toDocumentListItem(document, now));
};

// The same for GET /documents?scope=shared, keeping who shared each
// document and the user's role in it.
const getSharedDocumentListItems = (
  documents: readonly DocumentSharedSummaryDto[],
  now: Date,
): DocumentListItem[] => {
  return documents.map((document) => ({
    ...toDocumentListItem(document, now),
    sharing: { ownerEmail: document.owner.email, role: document.access },
  }));
};

export { getDocumentListItems, getSharedDocumentListItems };
