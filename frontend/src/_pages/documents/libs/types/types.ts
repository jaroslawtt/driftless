import {
  type DocumentListScope,
  type DocumentRoleValue,
  type DocumentSummaryDto,
} from "@shared/index";
import { type DOCUMENTS_VIEWS } from "../constants/constants";

type DocumentsView = (typeof DOCUMENTS_VIEWS)[number];

// Which documents the screen lists, as the `tab` search parameter spells
// it: the user's own (no parameter) or those shared with them
// (`?tab=shared`). The values are the `scope` of GET /documents; the
// archive and Trash scopes (ADR-0011) get their tabs in ticket
// archive-and-trash/04.
type DocumentsTab = (typeof DocumentListScope)["OWNED" | "SHARED"];

// Who shared a document with the user and what they may do in it, or `null`
// for one of the user's own documents.
type DocumentListItemSharing = {
  ownerEmail: string;
  role: DocumentRoleValue;
} | null;

// One document as the Documents lists draw it: the list item from
// GET /documents, its page, and when it was last edited as text ("4 minutes
// ago"), drawn on the server.
type DocumentListItem = Pick<
  DocumentSummaryDto,
  "excerpt" | "id" | "title" | "version"
> & {
  href: string;
  editedLabel: string;
  sharing: DocumentListItemSharing;
};

export {
  type DocumentListItem,
  type DocumentListItemSharing,
  type DocumentsTab,
  type DocumentsView,
};
