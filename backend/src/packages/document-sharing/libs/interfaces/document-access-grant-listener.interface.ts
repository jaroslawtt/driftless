import { type DocumentRoleValue } from "@shared/index";

type DocumentAccessGrant = {
  // The user's effective role after the change.
  role: DocumentRoleValue;
  documentId: string;
  // The document's owner, who gave the access or whose link did.
  actorId: string;
  // The effective role (`document_members.role`) before the change; null when
  // the user had no row.
  previousRole: DocumentRoleValue | null;
  // The user who got the access.
  userId: string;
};

// Told after a commit that a user got access to a document for the first
// time or a higher role (ADR-0021, decision 3.1). Called without `await`: a
// slow or failing listener never changes the answer. The notifications
// package implements it and hands itself over by `setAccessGrantListener`, so
// document-sharing never imports notifications. `IDocumentAccessListener`
// stays the room registry's.
interface IDocumentAccessGrantListener {
  onDocumentAccessGranted(grant: DocumentAccessGrant): Promise<void> | void;
}

export { type DocumentAccessGrant, type IDocumentAccessGrantListener };
