import { type DocumentRoleValue } from "@shared/index";

// A member as the repository reads it: the membership row and the user's
// email.
type DocumentMemberObject = {
  email: string;
  joinedAt: Date;
  role: DocumentRoleValue;
  userId: string;
};

export { type DocumentMemberObject };
