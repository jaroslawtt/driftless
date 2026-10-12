import { type DocumentRoleValue } from "@shared/index";

type DocumentAccessChange = {
  documentId: string;
  userId: string;
};

// Told when a member's access to a document changed after the change is
// stored, so open websocket connections learn it (ADR-0010, decision 10).
// The collaboration package's room registry implements it and is handed to
// DocumentSharingService in that package's barrel, so document-sharing
// never imports collaboration. `onRoleChanged` may name the role the member
// already had (a join that kept it): the listener compares.
interface IDocumentAccessListener {
  onMemberRemoved(change: DocumentAccessChange): void;
  onRoleChanged(
    change: DocumentAccessChange & { role: DocumentRoleValue },
  ): void;
}

export { type DocumentAccessChange, type IDocumentAccessListener };
