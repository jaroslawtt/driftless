// The stored document cannot be opened in a room: its collaboration state
// or content fails the content check. Reopening would fail the same way, so
// the registry closes with CANNOT_OPEN, a code clients do not reconnect
// after, rather than 1011.
class CollaborationRoomUnreadableError extends Error {
  public constructor() {
    super("The stored document fails the content check.");
    this.name = "CollaborationRoomUnreadableError";
  }
}

export { CollaborationRoomUnreadableError };
