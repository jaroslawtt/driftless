// The oldest Bun that streams a set export safely (ADR-0025, decision 6):
// before it a streaming response piles up in memory behind a slow client and
// is never cancelled when the client leaves. `backend/package.json`'s
// `engines.bun` is ">=" this, and a test holds the two together.
const EXPORT_MIN_BUN_VERSION = "1.4.0";

export { EXPORT_MIN_BUN_VERSION };
