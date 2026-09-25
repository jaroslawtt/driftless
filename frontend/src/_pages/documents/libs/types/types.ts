import { type DocumentSummaryDto } from "@shared/index";
import { type DOCUMENTS_VIEWS } from "../constants/constants";

type DocumentsView = (typeof DOCUMENTS_VIEWS)[number];

// One document as the Documents lists draw it: the list item from
// GET /documents, its page, and when it was last edited as text ("4 minutes
// ago"), drawn on the server.
type DocumentListItem = Pick<
  DocumentSummaryDto,
  "excerpt" | "id" | "title" | "version"
> & {
  href: string;
  editedLabel: string;
};

export { type DocumentListItem, type DocumentsView };
