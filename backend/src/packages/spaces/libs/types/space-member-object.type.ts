import { type DocumentRoleValue } from "@shared/index";

// A member of a space with the email only the space's owner reads.
type SpaceMemberObject = {
  email: string;
  joinedAt: Date;
  role: DocumentRoleValue;
  userId: string;
};

export { type SpaceMemberObject };
