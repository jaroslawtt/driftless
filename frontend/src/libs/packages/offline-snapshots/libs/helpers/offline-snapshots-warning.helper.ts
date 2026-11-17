// The kind of the last failure warned about, until a transaction commits: a
// full disk would otherwise warn on every write. Every failure of the
// snapshots is a console.warn and an answer the caller can read, never a
// throw: the editor works as it did without them (ADR-0023, decision 2).
let lastWarning: null | string = null;

const warnOfflineSnapshotsUnavailable = (error: unknown): void => {
  const kind = error instanceof Error ? `${error.name}: ${error.message}` : "";

  if (lastWarning === kind) {
    return;
  }

  lastWarning = kind;
  console.warn("Offline snapshots are unavailable:", error);
};

const clearOfflineSnapshotsWarning = (): void => {
  lastWarning = null;
};

export { clearOfflineSnapshotsWarning, warnOfflineSnapshotsUnavailable };
