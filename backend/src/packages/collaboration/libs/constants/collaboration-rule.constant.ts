import { type CollaborationRoomTiming } from "../types/types";

// A ticket is valid for 30 seconds after it is issued (ADR-0010, decision
// 3): long enough for the browser to open the websocket, short enough that
// a ticket seen in an access log is already spent or expired.
const COLLABORATION_TICKET_LIFETIME = 30_000;

// ADR-0010, decisions 2 and 5: a write 2 s after the last change, at least
// every 10 s while typing goes on, and a room closed 30 s after its last
// connection left.
const COLLABORATION_ROOM_TIMING: CollaborationRoomTiming = {
  closeDelay: 30_000,
  saveDelay: 2000,
  saveMaxDelay: 10_000,
};

export { COLLABORATION_ROOM_TIMING, COLLABORATION_TICKET_LIFETIME };
