const DocumentPublicationRule = {
  // PUT and DELETE of one user a minute (ADR-0029, decision 8).
  WRITES_PER_MINUTE: 30,
  // The PUT body is empty or `{}`; a larger one is refused before it is read.
  REQUEST_BODY_MAX_BYTES: 1024,
} as const;

const DocumentPublicationMessage = {
  INVALID_PAYLOAD: "Invalid publication payload",
  NOT_FOUND: "Not found",
  RATE_LIMITED: "Too many attempts. Try again later.",
} as const;

export { DocumentPublicationMessage, DocumentPublicationRule };
