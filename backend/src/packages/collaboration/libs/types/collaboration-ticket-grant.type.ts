// What a ticket admits to (ADR-0010, decision 3): one user, through one
// session, to one document, with the schema version the client's editor was
// built with. The role is not kept: the upgrade reads it from the database
// again. The user's full name is kept for presence (decision 14): read with
// the session when the ticket was issued, at most a ticket's lifetime ago.
type CollaborationTicketGrant = {
  documentId: string;
  schemaVersion: string;
  sessionTokenHash: string;
  userId: string;
  userName: string;
};

export { type CollaborationTicketGrant };
