const AccountRule = {
  // A request body past it is 413 before it is read (ADR-0024, decision 15).
  REQUEST_BODY_MAX_BYTES: 4096,
  // The longest user agent a session keeps, in code points (ADR-0024,
  // decision 6); a longer one is cut.
  USER_AGENT_MAX_LENGTH: 512,
  // The avatar (ADR-0024, decision 9): the browser crops a picture to a
  // square of AVATAR_SIZE pixels and encodes it again; the server takes a
  // PNG, JPEG or WebP of at most AVATAR_MAX_BYTES and AVATAR_MAX_SIDE pixels
  // a side.
  AVATAR_SIZE: 256,
  AVATAR_MAX_BYTES: 512 * 1024,
  AVATAR_MAX_SIDE: 1024,
} as const;

export { AccountRule };
