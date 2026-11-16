// The purger's schedule (ADR-0021, decision 9).
const NotificationRetentionRule = {
  // Rows one run's batch takes at most.
  BATCH_SIZE: 100,
  // Milliseconds from the end of one run to the start of the next.
  INTERVAL: 3_600_000,
} as const;

export { NotificationRetentionRule };
