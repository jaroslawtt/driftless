// A request a rate limiter refused: the controller answers 429 with
// `Retry-After` set to these seconds (ADR-0024, decision 7).
class RateLimitedError extends Error {
  public readonly retryAfterSeconds: number;

  public constructor(retryAfterSeconds: number) {
    super("Rate limited");
    this.name = "RateLimitedError";
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export { RateLimitedError };
