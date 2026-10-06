// Close codes of the websocket endpoint (ADR-0010, decision 9). y-websocket
// does not reconnect after 4400–4499 and does reconnect after the others,
// so the final refusals sit in that range.
const CollaborationCloseCode = {
  // The connection's role changed: take a new ticket, open a new editor.
  ROLE_CHANGED: 4000,
  // The process is stopping: reconnect with a new ticket.
  SERVER_RESTART: 1012,
  // The session was revoked or expired.
  SESSION_ENDED: 4401,
  // The member was removed from the document.
  ACCESS_REVOKED: 4403,
  // The document no longer exists.
  DOCUMENT_DELETED: 4404,
  // The document is open in a room of another protocol.
  PROTOCOL_CONFLICT: 4409,
  // A change failed the content check and was not applied, or a message
  // could not be read.
  INVALID_CHANGE: 4422,
  // The client's document schema differs from the server's.
  SCHEMA_MISMATCH: 4426,
} as const;

export { CollaborationCloseCode };
