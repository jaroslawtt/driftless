// Limits of ADR-0021, decision 9. The first four and MENTIONABLE_MAX are
// preliminary (tickets 02 and 07 confirm them by measurement).
const NotificationLimit = {
  // Rows a user keeps; a write past it evicts the oldest (read ones first).
  PER_USER_MAX: 500,
  // Read rows go this many days after `read_at`.
  READ_RETENTION_DAYS: 30,
  // Unread rows go this many days after `last_at`.
  UNREAD_RETENTION_DAYS: 90,
  PAGE_SIZE: 20,
  PAGE_SIZE_MAX: 50,
  REQUEST_BODY_MAX_BYTES: 4 * 1024,
  // Per user, in one process: list and unread count.
  READS_PER_MINUTE: 60,
  // Per user, in one process: read, read-all and PUT preferences.
  WRITES_PER_MINUTE: 30,
  // Candidates `GET /documents/:id/mentionable` answers (ticket 04).
  MENTIONABLE_MAX: 10,
  // The `mentionable` bucket belongs to the document-comments package.
  MENTIONABLE_PER_MINUTE: 120,
} as const;

export { NotificationLimit };
