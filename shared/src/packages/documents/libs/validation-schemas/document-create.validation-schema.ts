import { z } from "zod";
import { DocumentValidationRule } from "../enums/enums";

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
const documentCreate = z.strictObject({
  state: z.base64().min(1).max(DocumentValidationRule.STATE_MAX_LENGTH),
  draftId: z.uuid().optional(),
});

export { documentCreate };
