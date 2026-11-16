// Timings of the "@" picker in a comment field (ADR-0021, decision 5;
// ticket notifications/06).
const COMMENT_MENTION_RULE = {
  // The wait after the last keystroke before `mentionable` is asked: it is
  // limited to 120 requests a minute per user.
  SEARCH_DELAY_MS: 200,
  // How long a 429 is waited out when its `Retry-After` is missing, and the
  // longest wait taken from one.
  RETRY_DEFAULT_MS: 1000,
  RETRY_MAX_MS: 5000,
  // 429s waited out for one query before the picker says it could not load.
  RETRY_ATTEMPTS: 5,
} as const;

export { COMMENT_MENTION_RULE };
