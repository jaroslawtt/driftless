import { type DocumentAccessValue, type DocumentSpaceDto } from "@shared/index";
import { type DocumentObject } from "./document-object.type";

// A list row as the repository reads it: every column but `content` and
// `owner_id`, so a list page never loads the JSON, plus the owner's email
// and full name and the caller's access (ADR-0013, decision 2).
type DocumentSummaryObject = Omit<DocumentObject, "content" | "ownerId"> & {
  access: DocumentAccessValue;
  ownerEmail: string;
  ownerFullName: string;
  // The caller's own place of the document, else null (ADR-0020).
  space: DocumentSpaceDto | null;
};

export { type DocumentSummaryObject };
