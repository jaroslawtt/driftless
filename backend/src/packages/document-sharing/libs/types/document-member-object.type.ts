import { type DocumentRoleValue } from "@shared/index";

// A member as the repository reads it: the membership row and the user's
// email.
type DocumentMemberObject = {
  // The role the owner or the document's link gave; null for a member that
  // only has a space role.
  directRole: DocumentRoleValue | null;
  email: string;
  joinedAt: Date;
  role: DocumentRoleValue;
  // The member's space, when the role comes in part from it.
  spaceId: null | string;
  spaceName: null | string;
  userId: string;
};

export { type DocumentMemberObject };
