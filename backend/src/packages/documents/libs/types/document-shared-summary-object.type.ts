import { type DocumentRoleValue } from "@shared/index";
import { type DocumentSummaryObject } from "./document-summary-object.type";

// A row of the list of documents shared with a user: the user's access is
// always their role as a member.
type DocumentSharedSummaryObject = DocumentSummaryObject & {
  access: DocumentRoleValue;
};

export { type DocumentSharedSummaryObject };
