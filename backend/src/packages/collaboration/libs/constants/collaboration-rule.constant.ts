import { DocumentValidationRule } from "@shared/index";
import { type HistorySchedulerTiming } from "../packages/history-scheduler/history-scheduler";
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
  sessionCheckInterval: 60_000,
};

// Automatic history points (ADR-0017, decision 3): 30 s after the last
// change, at most 5 min after the first change not yet covered; a failed
// capture is retried every 30 s, 5 times at most.
const COLLABORATION_HISTORY_TIMING: HistorySchedulerTiming = {
  idleDelay: 30_000,
  maxAttempts: 5,
  maxDelay: 300_000,
  retryDelay: 30_000,
};

// A Y.Doc state of 4 MiB: four times the content limit (1 MiB of JSON,
// whose state is about the same size) leaves room for the deletion history
// a document gathers; past it the room takes no more changes. Shared with
// POST /documents, which refuses a new document's state past it.
const MAX_STATE_BYTES = DocumentValidationRule.STATE_MAX_BYTES;

const COLLABORATION_ROOM_LIMITS: CollaborationRoomLimits = {
  // Tabs of one person, all documents together.
  maxConnectionsPerUser: 20,
  maxPendingBytes: 4 * MEBIBYTE,
  maxStateBytes: MAX_STATE_BYTES,
};

// Rates (ADR-0010, «Уточнение 2026-10-06»; second review of PR #37). The
// editor sends presence on every selection change, unthrottled: a mouse
// selection 60–120 a second, a held Backspace about 60 (with as many
// updates). Presence past 30 a second (60 at once) is coalesced to the
// latest, never refused. Sync messages are what costs a check of the whole
// document: 100 a second (300 at once) leaves room for key repeat; past it
// the connection is closed with RATE_LIMITED.
const YJS_ROOM_LIMITS: YjsRoomLimits = {
  awarenessRate: { capacity: 60, rate: 30 },
  keepAliveInterval: 10_000,
  // A cursor, a selection and a name take well under a kilobyte.
  maxAwarenessBytes: 64 * 1024,
  // ADR-0019, decision 3 says "about 60 bytes": a UUID, a version and two
  // varuints take 48 at most, so 64 never refuses a real notice.
  maxCommentNoticeBytes: 64,
  maxQueuedBytes: 4 * MEBIBYTE,
  maxStateBytes: MAX_STATE_BYTES,
  queryAwarenessInterval: 5000,
  syncRate: { capacity: 300, rate: 100 },
};

// The transport's own guard, below any protocol: every message is decoded
// before the room can drop it, so a connection is closed past 300 messages
// a second (1000 at once), above the room's presence and sync rates
// together; 1 MiB a second, 4 MiB at once (two messages of the 2 MiB
// maximum, a large paste or a first sync).
const COLLABORATION_RATE_LIMITS: CollaborationRateLimits = {
  bytes: { capacity: 4 * MEBIBYTE, rate: MEBIBYTE },
  messages: { capacity: 1000, rate: 300 },
};

export {
  COLLABORATION_HISTORY_TIMING,
  COLLABORATION_RATE_LIMITS,
  COLLABORATION_ROOM_LIMITS,
  COLLABORATION_ROOM_TIMING,
  COLLABORATION_TICKET_LIFETIME,
  COLLABORATION_TICKETS_PER_USER,
  YJS_ROOM_LIMITS,
};
