// The coded refusals of the account routes (ADR-0024, decision 5). A wrong
// current password is 403, never 401: the frontend reads a 401 as an expired
// session and leaves the page.
const AccountErrorCode = {
  // 403 of POST /account/password, /account/email and /account/delete.
  WRONG_PASSWORD: "wrong-password",
  // 409 of DELETE /account/sessions/:sessionId for the caller's own session:
  // that one ends with the ordinary Sign out.
  CURRENT_SESSION: "current-session",
  // 422 of POST /account/email for the account's own address after
  // normalization: nothing is written and no mail goes.
  SAME_EMAIL: "same-email",
  // 422 of POST /account/delete: the typed email is not the account's after
  // normalization; nothing is deleted.
  EMAIL_MISMATCH: "email-mismatch",
  // 409 of the routes that need the account's password, for an account with
  // none (ADR-0026, decision 5): nothing is written.
  PASSWORD_REQUIRED: "password-required",
  // 409 of POST /account/password/setup for an account that has a password
  // (ADR-0026, decision 5): it changes it with the current one.
  PASSWORD_ALREADY_SET: "password-already-set",
  // 413 of PUT /account/avatar: a body past AccountRule.AVATAR_MAX_BYTES.
  AVATAR_TOO_LARGE: "avatar-too-large",
  // 422 of PUT /account/avatar: not a PNG, JPEG or WebP by its first bytes,
  // or a header the server cannot read the size from.
  INVALID_AVATAR: "invalid-avatar",
  // 422 of PUT /account/avatar: a side past AccountRule.AVATAR_MAX_SIDE.
  AVATAR_DIMENSIONS: "avatar-dimensions",
} as const;

type AccountErrorCodeValue =
  (typeof AccountErrorCode)[keyof typeof AccountErrorCode];

export { AccountErrorCode, type AccountErrorCodeValue };
