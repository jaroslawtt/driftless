import { z } from "zod";
import { DocumentAccess, DocumentRole } from "../../../documents/documents";

// ISO 8601: JSON has no Date.
const spaceFolder = z.object({
  id: z.string(),
  name: z.string(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

// A space with its folders, oldest first. `access` is the caller's: `owner`,
// or the role of a member (ADR-0020, decision 4); `owner` is the owner's
// full name, never an email, and never the members.
const space = z.object({
  id: z.string(),
  name: z.string(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  access: z.enum(DocumentAccess),
  owner: z.object({ fullName: z.string() }),
  folders: z.array(spaceFolder),
});

const spaceList = z.object({ spaces: z.array(space) });

// The link of a space: `/space-invite/<token>` opens it (ADR-0020,
// decision 4). The token is stored as is, so the owner can copy it again.
const spaceShareLink = z.object({
  token: z.string().min(1),
  role: z.enum(DocumentRole),
});

// A user who joined the space, seen by its owner alone.
const spaceMember = z.object({
  userId: z.string(),
  email: z.string(),
  role: z.enum(DocumentRole),
  // ISO 8601: when the user first joined.
  joinedAt: z.iso.datetime(),
});

// GET /spaces/:id/sharing: the link, if there is one, and the members in the
// order they joined.
const spaceSharing = z.object({
  link: spaceShareLink.nullable(),
  members: z.array(spaceMember),
});

// POST /space-links/:token/join: the space the link opens and the caller's
// access to it after joining.
const spaceLinkJoin = z.object({
  spaceId: z.string(),
  access: z.enum(DocumentAccess),
});

export {
  space,
  spaceFolder,
  spaceLinkJoin,
  spaceList,
  spaceMember,
  spaceSharing,
  spaceShareLink,
};
