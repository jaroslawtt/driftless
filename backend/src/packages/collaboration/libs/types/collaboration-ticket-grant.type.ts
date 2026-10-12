import { type DocumentAccessValue } from "@shared/index";

// What a ticket admits to (ADR-0010, decision 3): one user, through one
// session, to one document, with the schema version the client's editor was
// built with. `access` is the role the ticket's answer told the client; the
// upgrade reads the role from the database again and, when it differs (the
// owner changed it in between), closes the connection with ROLE_CHANGED so
// the client takes a new ticket with the new role (ticket collaboration/05). The user's full name is kept for presence (decision 14): read with
// the session when the ticket was issued, at most a ticket's lifetime ago.
type CollaborationTicketGrant = {
  access: DocumentAccessValue;
  documentId: string;
  schemaVersion: string;
  sessionTokenHash: string;
  userId: string;
  userName: string;
};

export { type CollaborationTicketGrant };
