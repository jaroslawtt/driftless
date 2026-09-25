import { type DocumentSummaryDto } from "@shared/index";
import { type DocumentListItem } from "../types/types";
import {
  capitalize,
  getDocumentPath,
  getRelativeTimeLabel,
} from "~/libs/helpers/helpers";

// The API's list items as the lists draw them, with labels from the moment
// the page is drawn.
const getDocumentListItems = (
  documents: readonly DocumentSummaryDto[],
  now: Date,
): DocumentListItem[] => {
  return documents.map(({ id, title, excerpt, version, updatedAt }) => ({
    id,
    title,
    excerpt,
    version,
    href: getDocumentPath(id),
    editedLabel: capitalize(getRelativeTimeLabel(updatedAt, now)),
  }));
};

export { getDocumentListItems };
