import { type DocumentRoleValue } from "@shared/index";

// One (document, user) pair whose effective role the recompute changed
// (ADR-0020, decision 1): `before` is the role of the row before the
// statements, null for a row it inserted; `after` is the role after, null for
// a row it deleted.
type SpaceAccessChange = {
  after: DocumentRoleValue | null;
  before: DocumentRoleValue | null;
  documentId: string;
  userId: string;
};

export { type SpaceAccessChange };
