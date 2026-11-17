// The coded refusals of the account routes (ADR-0024, decision 5). A wrong
// current password is 403, never 401: the frontend reads a 401 as an expired
// session and leaves the page.
const AccountErrorCode = {
  // 403 of POST /account/password.
  WRONG_PASSWORD: "wrong-password",
  // 409 of DELETE /account/sessions/:sessionId for the caller's own session:
  // that one ends with the ordinary Sign out.
  CURRENT_SESSION: "current-session",
  // 422 of POST /account/email for the account's own address after
  // normalization: nothing is written and no mail goes.
  SAME_EMAIL: "same-email",
} as const;

type AccountErrorCodeValue =
  (typeof AccountErrorCode)[keyof typeof AccountErrorCode];

export { AccountErrorCode, type AccountErrorCodeValue };
