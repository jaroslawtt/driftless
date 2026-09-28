import {
  type DocumentSharedSummaryDto,
  type DocumentSummaryDto,
} from "@shared/index";
import { type DocumentListItem } from "../types/types";
import {
  capitalize,
  getDocumentPath,
  getRelativeTimeLabel,
} from "~/libs/helpers/helpers";

const toDocumentListItem = (
  { id, title, excerpt, version, updatedAt }: DocumentSummaryDto,
  now: Date,
): DocumentListItem => ({
  id,
  title,
  excerpt,
  version,
  href: getDocumentPath(id),
  editedLabel: capitalize(getRelativeTimeLabel(updatedAt, now)),
  sharing: null,
});

// The API's list items as the lists draw them, with labels from the moment
// the page is drawn.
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
