import { type DocumentMemberResponseDto } from "@shared/index";
import { type DocumentSharingMember } from "../types/types";

// The part of a member the Share dialog shows: when the member joined stays
// on the server.
const toDocumentSharingMember = ({
  userId,
  email,
  role,
}: DocumentMemberResponseDto): DocumentSharingMember => {
  return { userId, email, role };
};

export { toDocumentSharingMember };
