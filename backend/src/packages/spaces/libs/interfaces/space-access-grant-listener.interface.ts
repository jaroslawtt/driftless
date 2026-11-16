import { type DocumentRoleValue } from "@shared/index";

type SpaceAccessGrant = {
  // The user's role in the space after the change.
  role: DocumentRoleValue;
  // The space's owner, who gave the access or whose link did.
  actorId: string;
  // The role before the change; null when the user was not a member.
  previousRole: DocumentRoleValue | null;
  spaceId: string;
  // The user who got the access.
  userId: string;
};

// Told after a commit that a user joined a space or got a higher role in it,
// once per action and never per document (ADR-0021, decision 3.2). Called
// without `await`. The notifications package implements it and hands itself
// over by `setAccessGrantListener`, so spaces never imports notifications.
// `SpaceAccessService.announce` and `IDocumentAccessListener` do not change.
interface ISpaceAccessGrantListener {
  onSpaceAccessGranted(grant: SpaceAccessGrant): Promise<void> | void;
}

export { type ISpaceAccessGrantListener, type SpaceAccessGrant };
