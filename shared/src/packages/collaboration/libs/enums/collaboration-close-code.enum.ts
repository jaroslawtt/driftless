// Close codes of the websocket endpoint (ADR-0010, decision 9). y-websocket
// does not reconnect after 4400–4499 and does reconnect after the others,
// so the final refusals sit in that range.
const CollaborationCloseCode = {
  // The connection's role changed: take a new ticket, open a new editor.
  ROLE_CHANGED: 4000,
  // The process is stopping: reconnect with a new ticket.
  SERVER_RESTART: 1012,
  // The stored document cannot be opened in a room (its state or content
  // fails the content check): reconnecting would fail the same way.
  CANNOT_OPEN: 4400,
  // The session was revoked or expired.
  SESSION_ENDED: 4401,
  // The member was removed from the document.
  ACCESS_REVOKED: 4403,
  // The document no longer exists.
  DOCUMENT_DELETED: 4404,
  // The owner moved the document to Trash (ADR-0011, decision 6): it still
  // exists and may be restored, but no one edits it there, and a member
  // has no access until it is restored. Final, like every 44xx.
  DOCUMENT_TRASHED: 4410,
  // The document's state was replaced by a restore (ADR-0017, decisions 4–6),
  // or the connection was bound to another generation than the document has:
  // nothing of this connection's Y.Doc may reach the new generation. Final;
  // the client keeps its unsent work as a local copy and reloads.
  GENERATION_CHANGED: 4411,
  // The document is open in a room of another protocol, or its row was
  // written by something else between the room's read and its first write.
  PROTOCOL_CONFLICT: 4409,
  // The document's Y.Doc state, or a message, a queue of messages or
  // presence, grew past its limit.
  DOCUMENT_TOO_LARGE: 4413,
  // A change failed the content check and was not applied, or a message
  // could not be read.
  INVALID_CHANGE: 4422,
  // The client's document schema differs from the server's.
  SCHEMA_MISMATCH: 4426,
  // The server runs the generation-aware protocol (ADR-0017, decision 6) and
  // the client does not speak it: it must be updated. Final.
  CLIENT_UPDATE_REQUIRED: 4427,
  // The connection sent more messages or bytes than the rate allows, or
  // the user has too many connections open.
  RATE_LIMITED: 4429,
} as const;

export { CollaborationCloseCode };
