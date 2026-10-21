import {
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
  getTrashPurgeDays,
} from "~/libs/helpers/helpers";

const RELATIVE_DAYS = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

// When the purge deletes a document in Trash, in the days
// getTrashPurgeDays counts — the day the editor's banner names: "in 30
// days" just after the move, then "tomorrow" and "today" on that date,
// also once the deadline has passed and the hourly purge has not yet run.
const getPurgeLabel = (trashedAt: string, now: Date): string => {
  return `Deleted forever ${RELATIVE_DAYS.format(getTrashPurgeDays(trashedAt, now), "day")}`;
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
  {
    id,
    title,
    excerpt,
    version,
    createdAt,
    updatedAt,
    trashedAt,
  }: DocumentSummaryDto,
  now: Date,
): DocumentListItem => ({
  id,
  title,
  excerpt,
  version,
  href: getDocumentPath(id),
  editedLabel: capitalize(getRelativeTimeLabel(updatedAt, now)),
  createdLabel: capitalize(getRelativeTimeLabel(createdAt, now)),
  sharing: null,
  trash: getTrashLabels(trashedAt, now),
});

// The API's list items as the lists draw them, with labels from the moment
// the page is drawn, in UTC as every list label ("Last edited", the table's
// "Created"). A document in Trash (`scope=trashed`) also gets when it was
// deleted and when it will be deleted forever.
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
