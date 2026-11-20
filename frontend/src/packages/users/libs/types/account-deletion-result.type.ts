// Why a deletion of the account did not happen (ADR-0024, decisions 11 and
// 12); in every case nothing was deleted, on the server or in the browser.
// `wrong-password` the 403, `email-mismatch` the 422 of a typed email that
// is not the account's, `rate-limited` a 429, `invalid` a body the schema or
// the backend refuses (413, 422), `session-changed` a session cookie of
// another user than the page's (someone signed in as another user in this
// browser since), `not-sent` a session check that failed before the request
// went, `not-deleted` an unknown outcome after which GET /auth/me answered
// that the account is still there, `password-required` the 409 of an account
// with no password.
type AccountDeletionRefusal =
  | "email-mismatch"
  | "invalid"
  | "not-deleted"
  | "not-sent"
  | "password-required"
  | "rate-limited"
  | "session-changed"
  | "wrong-password";

// What the deletion's server action answers: `deleted` once the server said
// the account is gone (a 204, or a 401 of the check after an unknown
// outcome; the session cookies are deleted then), `refused` with a reason,
// or `unknown` when neither the deletion nor the check got an answer.
type AccountDeletionResult =
  | { status: "deleted" }
  | { status: "refused"; reason: AccountDeletionRefusal; message: string }
  | { status: "unknown" };

// GET /auth/me after an unknown outcome: `deleted` (a 401, or no cookie
// left; the cookies are deleted), `exists` (a 200), `unknown` (no answer).
type AccountDeletionStatus =
  | { status: "deleted" }
  | { status: "exists" }
  | { status: "unknown" };

export {
  type AccountDeletionRefusal,
  type AccountDeletionResult,
  type AccountDeletionStatus,
};
