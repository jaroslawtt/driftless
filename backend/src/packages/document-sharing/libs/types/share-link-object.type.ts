import { type DocumentRoleValue } from "@shared/index";

// A document's share link as the repository reads it.
type ShareLinkObject = {
  role: DocumentRoleValue;
  token: string;
};

export { type ShareLinkObject };
