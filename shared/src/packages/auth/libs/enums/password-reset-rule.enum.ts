const PasswordResetRule = {
  // A request body past it is 413 before it is read (ADR-0024, decision 15).
  REQUEST_BODY_MAX_BYTES: 4096,
  // The reset token: 32 random bytes in base64url without padding, the shape
  // of the backend's token package.
  TOKEN_PATTERN: /^[A-Za-z0-9_-]{43}$/,
} as const;

export { PasswordResetRule };
