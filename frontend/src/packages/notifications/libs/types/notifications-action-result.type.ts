// Why a notifications call was refused (ADR-0021, decision 8). `not-found`
// is a notification that is gone or hidden for the caller, `rate-limited` the
// 429 of the reads' or writes' bucket, `invalid` a query or body the schema
// or the backend refuses (413, 422), `error` anything else, and `unreachable`
// a call that never reached the backend, whose outcome is unknown.
type NotificationsFailure =
  | "error"
  | "invalid"
  | "not-found"
  | "rate-limited"
  | "unreachable";

type NotificationsActionResult<T> =
  | { status: "error"; reason: NotificationsFailure; message: string }
  | { status: "success"; data: T };

export { type NotificationsActionResult, type NotificationsFailure };
