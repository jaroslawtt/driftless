// The limits of one Yjs room (ADR-0010, «Уточнение 2026-10-06»), in bytes
// and milliseconds.
type YjsRoomLimits = {
  // How often every connection gets an empty presence message: y-websocket
  // closes a connection that received nothing for 30 s, and presence is no
  // longer echoed to its author.
  keepAliveInterval: number;
  // One presence message.
  maxAwarenessBytes: number;
  // Updates a writer sends before its first sync step 2, held until it
  // comes.
  maxQueuedBytes: number;
  // Y.encodeStateAsUpdate of the whole document, tombstones included.
  maxStateBytes: number;
  // The shortest time between two answered requests for presence.
  queryAwarenessInterval: number;
};

export { type YjsRoomLimits };
