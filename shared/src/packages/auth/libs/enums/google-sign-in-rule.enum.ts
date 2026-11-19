const GoogleSignInRule = {
  // A request body past it is 413 before it is read (ADR-0026, decision 5).
  REQUEST_BODY_MAX_BYTES: 4096,
  CODE_MAX_LENGTH: 2048,
  // RFC 7636: 43 to 128 characters of the unreserved set.
  CODE_VERIFIER_MIN_LENGTH: 43,
  CODE_VERIFIER_MAX_LENGTH: 128,
  CODE_VERIFIER_PATTERN: /^[\w.~-]+$/u,
  NONCE_MAX_LENGTH: 256,
  // The pending-link token: the shape of the backend's token package.
  LINK_TOKEN_PATTERN: /^[A-Za-z0-9_-]{43}$/,
  // Where Google sends the browser back: the frontend's route handler.
  CALLBACK_PATH: "/api/auth/google/callback",
  DEFAULT_ISSUER: "https://accounts.google.com",
} as const;

export { GoogleSignInRule };
