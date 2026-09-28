import { type DocumentRoleValue } from "@shared/index";
import { type DocumentSummaryObject } from "./document-summary-object.type";

// A row of the list of documents shared with a user: the list columns, the
// owner's email and the user's role as a member.
type DocumentSharedSummaryObject = DocumentSummaryObject & {
  access: DocumentRoleValue;
  ownerEmail: string;
};

export { type DocumentSharedSummaryObject };
