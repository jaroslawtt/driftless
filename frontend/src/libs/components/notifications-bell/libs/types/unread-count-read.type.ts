// What one read of the unread count came to. `unauthorized` is the route
// handler's own 401, `rate-limited` its 429 (with the seconds of
// `Retry-After`, null when it has no readable one), `error` anything else:
// a network failure, a 5xx, an answer off the schema.
type UnreadCountRead =
  | { status: "error" }
  | { status: "rate-limited"; retryAfterSeconds: null | number }
  | { status: "success"; unreadCount: number }
  | { status: "unauthorized" };

export { type UnreadCountRead };
