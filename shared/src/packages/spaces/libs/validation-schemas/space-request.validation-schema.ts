import { z } from "zod";
import { DocumentRole } from "../../../documents/documents";
import { spaceName } from "./space-name.validation-schema";

const spaceCreate = z.strictObject({ name: spaceName });
const spaceRename = z.strictObject({ name: spaceName });
const spaceFolderCreate = z.strictObject({ name: spaceName });
const spaceFolderRename = z.strictObject({ name: spaceName });
// PUT /spaces/:id/share-link and PATCH /spaces/:id/members/:userId: the role
// the link grants, or the member's new role.
const spaceRoleUpdate = z.strictObject({ role: z.enum(DocumentRole) });

export {
  spaceCreate,
  spaceFolderCreate,
  spaceFolderRename,
  spaceRename,
  spaceRoleUpdate,
};
