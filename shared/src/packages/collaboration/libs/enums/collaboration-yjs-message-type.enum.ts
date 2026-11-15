// The first varuint of a binary message in a Yjs room: y-websocket's own
// types (sync from y-protocols/sync, awareness, a request for awareness)
// and the server's ack, which y-protocols lacks (ADR-0010, decisions 2 and
// 8). An ack follows every accepted change and carries the server's state
// vector, so a client knows which of its changes the server holds. 2 is
// y-websocket's auth message, which the server never sends.
const CollaborationYjsMessageType = {
  SYNC: 0,
  AWARENESS: 1,
  QUERY_AWARENESS: 3,
  ACK: 4,
  // A comment thread changed (ADR-0019, decision 3): the server tells every
  // connection of the room the thread id, its version and whether it is
  // gone, never the text. Server to client only; a client that does not know
  // it skips it, and the server ignores one a client sends.
  COMMENTS: 5,
} as const;

export { CollaborationYjsMessageType };
