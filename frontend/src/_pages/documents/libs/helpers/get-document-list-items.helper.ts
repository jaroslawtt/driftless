import { DocumentAccess, type DocumentSummaryDto } from "@shared/index";
import {
  type DocumentListItem,
  type DocumentListItemSharing,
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

// Who shared the document with the user and their role in it, from the
// row's `owner` and `access` (ADR-0013, decision 2); none for the user's
// own document.
const getSharing = ({
  owner,
  access,
}: DocumentSummaryDto): DocumentListItemSharing => {
  return access === DocumentAccess.OWNER
    ? null
    : { ownerEmail: owner.email, ownerFullName: owner.fullName, role: access };
};

const toDocumentListItem = (
  document: DocumentSummaryDto,
  now: Date,
): DocumentListItem => {
  const { id, title, excerpt, version, createdAt, updatedAt, trashedAt } =
    document;

  return {
    id,
    title,
    excerpt,
    version,
    href: getDocumentPath(id),
    editedLabel: capitalize(getRelativeTimeLabel(updatedAt, now)),
    createdLabel: capitalize(getRelativeTimeLabel(createdAt, now)),
    sharing: getSharing(document),
    trash: getTrashLabels(trashedAt, now),
  };
};

// The API's list items as the lists draw them, with labels from the moment
// the page is drawn, in UTC as every list label ("Last edited", the table's
// "Created"). A document shared with the user keeps who shared it and the
// user's role; a document in Trash (`scope=trashed`) also gets when it was
// deleted and when it will be deleted forever.
const getDocumentListItems = (
  documents: readonly DocumentSummaryDto[],
  now: Date,
): DocumentListItem[] => {
  return documents.map((document) => toDocumentListItem(document, now));
};

export { getDocumentListItems };
