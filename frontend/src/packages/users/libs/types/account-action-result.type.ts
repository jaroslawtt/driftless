// Why an account call was refused (ADR-0024, decision 5). `wrong-password`
// the 403 of a password or email change, `email-taken` the 409 of an email
// change (another account holds the address), `same-email` its 422 for the
// account's own address, `not-found` a session that is gone, another
// user's or expired, `current-session` the 409 of ending one's own session
// (Sign out does that), `rate-limited` a 429, `invalid` a body the schema or
// the backend refuses (413, 422), `error` anything else, and `unreachable` a
// call that never reached the backend, whose outcome is unknown.
type AccountFailure =
  | "current-session"
  | "email-taken"
  | "error"
  | "invalid"
  | "not-found"
  | "rate-limited"
  | "same-email"
  | "unreachable"
  | "wrong-password";

type AccountActionResult<T> =
  | { status: "error"; reason: AccountFailure; message: string }
  | { status: "success"; data: T };

export { type AccountActionResult, type AccountFailure };
