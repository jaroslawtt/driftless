const AccountRule = {
  // A request body past it is 413 before it is read (ADR-0024, decision 15).
  REQUEST_BODY_MAX_BYTES: 4096,
  // The longest user agent a session keeps, in code points (ADR-0024,
  // decision 6); a longer one is cut.
  USER_AGENT_MAX_LENGTH: 512,
} as const;

export { AccountRule };
