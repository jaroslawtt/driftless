import { z } from "zod";
import { DocumentAccess } from "../../../documents/documents";

// A single-use pass to the websocket endpoint (ADR-0010, decision 3), the
// caller's role, read from the database when it was issued, and the id of
// the user the ticket was issued to: the session behind the cookie may
// belong to another user than the page that asked (ADR-0014, «Уточнение
// 2026-10-27»), and the page must not go on writing that user's local copy.
const collaborationTicketResponseValidationSchema = z.strictObject({
  ticket: z.string().min(1),
  expiresAt: z.iso.datetime(),
  access: z.enum([
    DocumentAccess.OWNER,
    DocumentAccess.EDITOR,
    DocumentAccess.VIEWER,
  ]),
  userId: z.guid(),
});

export { collaborationTicketResponseValidationSchema };
