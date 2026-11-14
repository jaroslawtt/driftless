// What a restore needs from the room registry (ADR-0017, decisions 4–5),
// without the document-versions package importing collaboration: the
// registry implements it and the collaboration barrel hands it over.
type RestoreRoomState = {
  // Content changes the room has accepted since it was built (deletions
  // included); a state vector alone does not move on a deletion.
  acceptedChanges: number;
  // The room's identity; null while the document has no room.
  instanceId: null | string;
};

type RestoreExclusiveAccess = {
  // The room as it is now, not as it was when the operation started.
  readonly state: () => RestoreRoomState;
  // Holds the room still (its messages wait, unacknowledged, up to the
  // existing limits; joins are refused with a retryable close), checks that
  // it is exactly `expected`, runs `commit` and then either releases the
  // room (nothing replaced, or the commit failed and the row is still in
  // the room's generation) or detaches it for good: its timers cancelled,
  // its writes and acks forbidden, its participants told. Throws
  // RestoreStateChangedError when the room is not `expected`.
  replace<T>(
    expected: RestoreRoomState,
    commit: () => Promise<{ replaced: boolean; value: T }>,
  ): Promise<T>;
};

interface IRestoreCoordinator {
  // One document's operations run one at a time, after the room's accepted
  // changes are written; throws when they cannot be.
  exclusive<T>(
    documentId: string,
    work: (access: RestoreExclusiveAccess) => Promise<T>,
  ): Promise<T>;
}

class RestoreStateChangedError extends Error {
  public constructor() {
    super("The document's room changed after the restore was prepared");
  }
}

export {
  type IRestoreCoordinator,
  type RestoreExclusiveAccess,
  type RestoreRoomState,
  RestoreStateChangedError,
};
