// When a room writes to the database and closes (ADR-0010, decisions 2 and
// 5), in milliseconds: `saveDelay` after the last accepted change, at most
// `saveMaxDelay` after the first unsaved one, and `closeDelay` after the
// last connection left.
type CollaborationRoomTiming = {
  closeDelay: number;
  saveDelay: number;
  saveMaxDelay: number;
};

export { type CollaborationRoomTiming };
