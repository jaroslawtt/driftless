// What one user and one room may hold in the registry (ADR-0010,
// «Уточнение 2026-10-06»).
type CollaborationRoomLimits = {
  // Open connections of one user, all documents together.
  maxConnectionsPerUser: number;
  // Bytes one connection may send while its room opens.
  maxPendingBytes: number;
  // The state a write may store; the room refuses changes past it first.
  maxStateBytes: number;
};

export { type CollaborationRoomLimits };
