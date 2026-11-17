// The IndexedDB database of the offline snapshots (ADR-0023, decision 2):
// its own, not `driftless-local-copies`, since the two have different rules
// for erasing (local copies survive the end of a session, snapshots do not).
// HEADS_STORE holds a small head per snapshot (everything but the Y.Doc), so
// eviction and the list read heads without loading megabytes of state;
// STATES_STORE holds the Y.Doc itself under the same key. META_STORE holds
// the user's switch (OFFLINE_FLAG_PREFIX + userId), the session marker's copy
// (SESSION_MARKER_KEY, ADR-0023, decision 5) and the "persist() asked" flag.
const OfflineDatabase = {
  NAME: "driftless-offline",
  VERSION: 1,
  HEADS_STORE: "heads",
  STATES_STORE: "states",
  META_STORE: "meta",
  USER_INDEX: "userId",
  OFFLINE_FLAG_PREFIX: "offlineAvailable:",
  PERSIST_FLAG_PREFIX: "persistAsked:",
  SESSION_MARKER_KEY: "sessionMarker",
} as const;

export { OfflineDatabase };
