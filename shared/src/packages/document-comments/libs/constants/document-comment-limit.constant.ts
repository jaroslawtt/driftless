// Starting limits of ADR-0019, decision 7 (not measured; ticket 06 checks them).
const DocumentCommentLimit = {
  BODY_MAX_CODE_POINTS: 2000,
  QUOTE_MAX_CODE_POINTS: 200,
  // Each relative position, after base64 decoding.
  ANCHOR_POSITION_MAX_BYTES: 256,
  OPEN_THREADS_MAX: 200,
  THREADS_MAX: 1000,
  COMMENTS_PER_THREAD_MAX: 100,
  // Mentions of one comment (ADR-0021, decision 5; preliminary).
  MENTIONS_MAX: 20,
  // The longest `q` of `GET /documents/:id/mentionable`.
  MENTIONABLE_QUERY_MAX_CODE_POINTS: 100,
  REQUEST_BODY_MAX_BYTES: 16 * 1024,
  WRITES_PER_MINUTE: 30,
  PAGE_SIZE: 20,
  PAGE_SIZE_MAX: 50,
} as const;

export { DocumentCommentLimit };
