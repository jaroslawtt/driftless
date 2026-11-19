// What a pending link keeps and for how long (ADR-0026, decision 9).
const PendingLinkRule = {
  // Ten minutes, and the link is used once.
  LIFETIME_MS: 10 * 60 * 1000,
  // All entries in this process; the oldest go first. Entries come only from
  // a verified Google token and no faster than the sign-in buckets allow, so
  // this is insurance.
  MAX: 1000,
} as const;

export { PendingLinkRule };
