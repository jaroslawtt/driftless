import { z } from "zod";
import { COLLABORATION_PROTOCOL_VERSION } from "../constants/collaboration-protocol-version.constant";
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
  // The document's generation when the ticket was issued (ADR-0017,
  // decision 6); the connection is bound to it. Compared by the client with
  // its bootstrap's before it sends any part of a local Y.Doc.
  generation: z.guid(),
  protocolVersion: z.literal(COLLABORATION_PROTOCOL_VERSION),
});

export { collaborationTicketResponseValidationSchema };
