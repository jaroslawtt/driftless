// READ_TIMEOUT: how long a caller waits for the store before it goes on
// without it (the same 1.5 s as the local copies), so an IndexedDB that
// never answers blocks nothing. MAX_BYTES: the budget of the Y.Doc bytes of
// one user in one browser (ADR-0023, decision 2); the real budget is the
// smaller of it and half of the free quota. WRITE_INTERVAL: the least time
// between two writes of one document's snapshot while it is being edited
// (measured in ticket offline-first/03: a 955 KB Y.Doc takes about 10 ms to
// encode and write, so one write in 10 s costs nothing the editor can feel).
// CLOCK_SKEW: how far back the clock may step before the session counts as
// ended (ADR-0023, decision 5).
const OfflineSnapshotRule = {
  READ_TIMEOUT: 1500,
  MAX_BYTES: 200 * 1024 * 1024,
  WRITE_INTERVAL: 10_000,
  CLOCK_SKEW: 5 * 60 * 1000,
} as const;

// The non-httpOnly cookie that carries only the end of the session in
// milliseconds since the epoch (ADR-0023, decision 5). Written and deleted
// only by the session package; read here.
const SESSION_EXPIRES_COOKIE_NAME = "session-expires";

export { OfflineSnapshotRule, SESSION_EXPIRES_COOKIE_NAME };
