// The one coded refusal of POST /auth/password-reset/confirm, a 400: an
// unknown, expired and used token answer alike (ADR-0024, decision 5).
const PasswordResetErrorCode = {
  INVALID_TOKEN: "invalid-token",
} as const;

type PasswordResetErrorCodeValue =
  (typeof PasswordResetErrorCode)[keyof typeof PasswordResetErrorCode];

export { PasswordResetErrorCode, type PasswordResetErrorCodeValue };
