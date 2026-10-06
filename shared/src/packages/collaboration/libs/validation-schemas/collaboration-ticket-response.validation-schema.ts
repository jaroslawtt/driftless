import { z } from "zod";
import { DocumentAccess } from "../../../documents/documents";

// A single-use pass to the websocket endpoint (ADR-0010, decision 3) and the
// caller's role, read from the database when it was issued.
const collaborationTicketResponseValidationSchema = z.strictObject({
  ticket: z.string().min(1),
  expiresAt: z.iso.datetime(),
  access: z.enum([
    DocumentAccess.OWNER,
    DocumentAccess.EDITOR,
    DocumentAccess.VIEWER,
  ]),
});

export { collaborationTicketResponseValidationSchema };
