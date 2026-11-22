const DocumentPublicationRule = {
  // PUT and DELETE of one user a minute (ADR-0029, decision 8).
  WRITES_PER_MINUTE: 30,
  // The PUT body is empty or `{}`; a larger one is refused before it is read.
  REQUEST_BODY_MAX_BYTES: 1024,
  // The guest routes (ADR-0029, decision 8), a minute each: pages and
  // pictures per client address (the only bucket that refuses), pages per
  // token and per process (they only warn).
  PAGES_PER_ADDRESS_PER_MINUTE: 60,
  PICTURES_PER_ADDRESS_PER_MINUTE: 300,
  PAGES_PER_TOKEN_PER_MINUTE: 600,
  PAGES_PER_PROCESS_PER_MINUTE: 3000,
  // Characters of a page's token (32 bytes in base64url).
  TOKEN_LENGTH: 43,
} as const;

const DocumentPublicationMessage = {
  INVALID_PAYLOAD: "Invalid publication payload",
  NOT_FOUND: "Not found",
  // The one answer of every "no" of the guest routes.
  PAGE_NOT_FOUND: "Page not found",
  RATE_LIMITED: "Too many attempts. Try again later.",
} as const;

export { DocumentPublicationMessage, DocumentPublicationRule };
