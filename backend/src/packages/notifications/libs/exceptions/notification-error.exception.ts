type NotificationErrorCode = "not-found" | "rate-limited";

const messages = {
  "not-found": "Notification not found",
  "rate-limited": "Too many notification requests; try again shortly",
} as const;

// A refusal of a notification route (ADR-0021, decision 8): there is no 409
// and no `code` in the answer, so only the HTTP status differs. Services
// know nothing about HTTP.
class NotificationError extends Error {
  public readonly code: NotificationErrorCode;

  // Seconds until the next token, for `rate-limited`.
  public readonly retryAfter: number;

  public constructor(code: NotificationErrorCode, retryAfter = 0) {
    super(messages[code]);
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

export { NotificationError };
