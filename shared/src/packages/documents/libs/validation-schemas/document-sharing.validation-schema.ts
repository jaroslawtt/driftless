import { z } from "zod";
import { DocumentAccess, DocumentRole } from "../enums/enums";

// PUT /documents/:id/share-link and PATCH /documents/:id/members/:userId:
// the role the link grants, or the member's new role.
const documentRoleUpdate = z.object({
  role: z.enum(DocumentRole),
});

// The document's share link: `/share/<token>` opens it (ADR-0008,
// decision 2). The token is stored as is, so the owner can copy it again
// (decision 4).
const shareLinkResponse = z.object({
  token: z.string().min(1),
  role: z.enum(DocumentRole),
});

// A user who joined the document by its link.
const documentMemberResponse = z.object({
  userId: z.string(),
  email: z.string(),
  role: z.enum(DocumentRole),
  // ISO 8601: when the user first joined.
  joinedAt: z.iso.datetime(),
});

// GET /documents/:id/sharing, for the owner: the link, if there is one, and
// the members in the order they joined.
const documentSharingResponse = z.object({
  link: shareLinkResponse.nullable(),
  members: z.array(documentMemberResponse),
});

// POST /share-links/:token/join: the document the link opens and the
// caller's access to it after joining.
const shareLinkJoinResponse = z.object({
  documentId: z.string(),
  access: z.enum(DocumentAccess),
});

export {
  documentMemberResponse,
  documentRoleUpdate,
  documentSharingResponse,
  shareLinkJoinResponse,
  shareLinkResponse,
};
