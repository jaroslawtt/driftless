type Bucket = {
  // The most at once.
  capacity: number;
  // Sustained, per second.
  rate: number;
};

// The limits of one Yjs room (ADR-0010, «Уточнение 2026-10-06»), in bytes
// and milliseconds.
type YjsRoomLimits = {
  // Presence messages of one connection. Past it they are not refused: the
  // latest one waits for the next token and older ones are dropped, since
  // the cursor plugin sends one per selection change, unthrottled.
  awarenessRate: Bucket;
  // How often every connection gets an empty presence message: y-websocket
  // closes a connection that received nothing for 30 s, and presence is no
  // longer echoed to its author.
  keepAliveInterval: number;
  // The longest COMMENTS notice (ADR-0019, decision 3: about 60 bytes, no
  // text); a longer one is not sent.
  maxCommentNoticeBytes: number;
  // One presence message.
  maxAwarenessBytes: number;
  // Updates a writer sends before its first sync step 2, held until it
  // comes.
  maxQueuedBytes: number;
  // Y.encodeStateAsUpdate of the whole document, tombstones included.
  maxStateBytes: number;
  // The shortest time between two answered requests for presence.
  queryAwarenessInterval: number;
  // Sync messages of one connection (each change costs a check of the whole
  // document); past it the connection is closed with RATE_LIMITED.
  syncRate: Bucket;
};

export { type YjsRoomLimits };
