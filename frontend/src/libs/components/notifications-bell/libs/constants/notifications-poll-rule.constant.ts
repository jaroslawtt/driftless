// The unread count's poll (ADR-0021, decision 1).
const NotificationsPollRule = {
  // A visible tab reads this often.
  INTERVAL_MS: 30_000,
  // No two reads closer than this; requests inside it make one read.
  MIN_GAP_MS: 5000,
  // What a 429 without a readable Retry-After skips.
  DEFAULT_RETRY_AFTER_SECONDS: 5,
} as const;

// The route handler the poll calls (not a server action: ADR-0021, decision 1).
const UNREAD_COUNT_ROUTE = "/api/notifications/unread-count";

// The bell shows this much, then "99+".
const UNREAD_BADGE_MAX = 99;

export { NotificationsPollRule, UNREAD_BADGE_MAX, UNREAD_COUNT_ROUTE };
