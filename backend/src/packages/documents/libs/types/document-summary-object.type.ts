import { type DocumentAccessValue, type DocumentSpaceDto } from "@shared/index";
import { type DocumentObject } from "./document-object.type";

// A list row as the repository reads it: every column but `content`, so a
// list page never loads the JSON, plus the owner's email, full name and
// avatar version (ADR-0024, decision 10) and the caller's access (ADR-0013,
// decision 2).
type DocumentSummaryObject = Omit<DocumentObject, "content"> & {
  access: DocumentAccessValue;
  // Null when the owner has no avatar.
  ownerAvatarVersion: null | number;
  ownerEmail: string;
  ownerFullName: string;
  // The caller's own place of the document, else null (ADR-0020).
  space: DocumentSpaceDto | null;
};

export { type DocumentSummaryObject };
