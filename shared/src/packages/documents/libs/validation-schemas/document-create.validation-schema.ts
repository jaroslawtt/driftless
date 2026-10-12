import { z } from "zod";
import { DocumentValidationRule } from "../enums/enums";

// POST /documents: the new document's Y.Doc as one Yjs update
// (Y.encodeStateAsUpdate), in base64 (ADR-0010, decision 6). The backend
// derives the content, title and excerpt from it, as a room's write does,
// so the request carries neither.
const documentCreate = z.strictObject({
  state: z.base64().min(1).max(DocumentValidationRule.STATE_MAX_LENGTH),
});

export { documentCreate };
