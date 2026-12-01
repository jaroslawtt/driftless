import { z } from "zod";
import { DocumentValidationRule } from "../enums/enums";

const lowercasedUuid = z.uuid().transform((id) => id.toLowerCase());

// POST /documents: the new document's Y.Doc as one Yjs update
// (Y.encodeStateAsUpdate), in base64 (ADR-0010, decision 6). The backend
// derives the content, title and excerpt from it, as a room's write does,
// so the request carries neither.
//
// `draftId`: the draft's id from `?draft=` of /documents/new, a UUID. It
// makes the create idempotent per owner (ticket collaboration-debt/02): a
// repeat with the same id — a create whose answer the browser lost — gets
// the document the first one made. Without it every create is a new
// document; the editor always sends it.
//
// `spaceId` and `folderId`: the place the new document is created in, as
// POST /documents/move takes it (ADR-0020, decision 3): a space of the
// caller's own, and a folder of it (`null` or left out: the space's root).
// Left out, the document is in no space, as before. A folder needs a space.
const documentCreate = z
  .strictObject({
    state: z.base64().min(1).max(DocumentValidationRule.STATE_MAX_LENGTH),
    draftId: z.uuid().optional(),
    spaceId: lowercasedUuid.optional(),
    folderId: lowercasedUuid.nullable().optional(),
  })
  .refine(
    ({ folderId, spaceId }) =>
      folderId === undefined || folderId === null || spaceId !== undefined,
    { message: "folderId requires spaceId", path: ["folderId"] },
  );

export { documentCreate };
