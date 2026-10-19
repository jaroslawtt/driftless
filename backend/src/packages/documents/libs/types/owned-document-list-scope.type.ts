import { type DocumentListScope } from "@shared/index";

// The lists of the caller's own documents (ADR-0011, decision 4): active,
// archived, in Trash. `shared` is read from the memberships instead.
type OwnedDocumentListScope = (typeof DocumentListScope)[
  | "ARCHIVED"
  | "OWNED"
  | "TRASHED"];

export { type OwnedDocumentListScope };
