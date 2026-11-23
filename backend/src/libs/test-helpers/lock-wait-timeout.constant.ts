// A process test waits for an advisory lock that a peer run on the shared
// driftless_test may hold for a whole file: waiting is correct, so the hook
// that waits must outlast the peer, not bun's default 5 s.
const LOCK_WAIT_TIMEOUT_MS = 120_000;

export { LOCK_WAIT_TIMEOUT_MS };
