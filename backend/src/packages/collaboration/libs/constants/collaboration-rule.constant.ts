import { type YjsRoomLimits } from "../packages/yjs-protocol/yjs-protocol";
import {
  type CollaborationRateLimits,
  type CollaborationRoomLimits,
  type CollaborationRoomTiming,
} from "../types/types";

const MEBIBYTE = 1024 * 1024;

// A ticket is valid for 30 seconds after it is issued (ADR-0010, decision
// 3): long enough for the browser to open the websocket, short enough that
// a ticket seen in an access log is already spent or expired.
const COLLABORATION_TICKET_LIFETIME = 30_000;

// Live tickets one user may hold; issuing one more drops that user's
// oldest. A reconnecting tab takes one per attempt.
const COLLABORATION_TICKETS_PER_USER = 20;

// ADR-0010, decisions 2 and 5: a write 2 s after the last change, at least
// every 10 s while typing goes on, and a room closed 30 s after its last
// connection left.
const COLLABORATION_ROOM_TIMING: CollaborationRoomTiming = {
  closeDelay: 30_000,
  saveDelay: 2000,
  saveMaxDelay: 10_000,
};

// A Y.Doc state of 4 MiB: four times the content limit (1 MiB of JSON,
// whose state is about the same size) leaves room for the deletion history
// a document gathers; past it the room takes no more changes.
const MAX_STATE_BYTES = 4 * MEBIBYTE;

const COLLABORATION_ROOM_LIMITS: CollaborationRoomLimits = {
  // Tabs of one person, all documents together.
  maxConnectionsPerUser: 20,
  maxPendingBytes: 4 * MEBIBYTE,
  maxStateBytes: MAX_STATE_BYTES,
};

const YJS_ROOM_LIMITS: YjsRoomLimits = {
  keepAliveInterval: 10_000,
  // A cursor, a selection and a name take well under a kilobyte.
  maxAwarenessBytes: 64 * 1024,
  maxQueuedBytes: 4 * MEBIBYTE,
  maxStateBytes: MAX_STATE_BYTES,
  queryAwarenessInterval: 5000,
};

// Typing sends an update and a presence message per keystroke: 50 messages
// a second sustained, 200 at once; 1 MiB a second, 4 MiB at once (two
// messages of the 2 MiB maximum, a large paste or a first sync).
const COLLABORATION_RATE_LIMITS: CollaborationRateLimits = {
  bytes: { capacity: 4 * MEBIBYTE, rate: MEBIBYTE },
  messages: { capacity: 200, rate: 50 },
};

export {
  COLLABORATION_RATE_LIMITS,
  COLLABORATION_ROOM_LIMITS,
  COLLABORATION_ROOM_TIMING,
  COLLABORATION_TICKET_LIFETIME,
  COLLABORATION_TICKETS_PER_USER,
  YJS_ROOM_LIMITS,
};
