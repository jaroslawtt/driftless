import { TokenBucket } from "~/libs/packages/token-bucket/token-bucket";

type Constructor = {
  // Requests a window allows: the bucket's capacity.
  limit: number;
  now?: () => number;
  // The window, in milliseconds: an empty bucket is full again after it.
  windowMs: number;
};

// One token bucket per key (a user id, a client address, an email) in this
// process: `limit` to spend at once, refilled evenly, `limit` per window
// (ADR-0021, decision 8; ADR-0024, decision 7). Several processes would each
// keep their own, as every limiter of the project does (ADR-0019).
class RateLimiter {
  // Seconds until one more request is allowed at the refill rate: the
  // `Retry-After` of a refusal.
  public readonly retryAfterSeconds: number;

  private readonly buckets = new Map<
    string,
    { bucket: TokenBucket; usedAt: number }
  >();

  private readonly limit: number;

  private readonly now: () => number;

  private sweptAt: number;

  private readonly windowMs: number;

  public constructor({ limit, now = Date.now, windowMs }: Constructor) {
    this.limit = limit;
    this.now = now;
    this.windowMs = windowMs;
    this.retryAfterSeconds = Math.ceil(windowMs / limit / 1000);
    this.sweptAt = now();
  }

  // Whether the key could spend one token now, without spending it (the
  // preflight of an export, ADR-0025, decision 8). A key with no bucket has
  // a full one.
  public peek(key: string): boolean {
    return this.buckets.get(key)?.bucket.peek(1) ?? true;
  }

  // Spends one token of the key's bucket; false when none is left.
  public take(key: string): boolean {
    const now = this.now();

    // A bucket full again after a window is the same as none: idle ones go.
    if (now - this.sweptAt >= this.windowMs) {
      for (const [id, { usedAt }] of this.buckets) {
        if (now - usedAt >= this.windowMs) this.buckets.delete(id);
      }

      this.sweptAt = now;
    }

    const entry = this.buckets.get(key) ?? {
      bucket: new TokenBucket({
        capacity: this.limit,
        now: this.now,
        rate: this.limit / (this.windowMs / 1000),
      }),
      usedAt: now,
    };

    entry.usedAt = now;
    this.buckets.set(key, entry);

    return entry.bucket.take(1);
  }
}

type ProcessConstructor = Constructor & {
  // What the one warning of a window says: a fixed text, never a key.
  label: string;
};

// One bucket for the whole process (ADR-0024, decision 7): a signal that
// someone is spending far more than people do. An empty bucket writes one
// warning a window; whether it also refuses is the caller's choice.
class ProcessRateLimiter {
  private readonly label: string;

  private readonly limiter: RateLimiter;

  private readonly now: () => number;

  private warnedAt: null | number = null;

  private readonly windowMs: number;

  public constructor({ label, now = Date.now, ...rest }: ProcessConstructor) {
    this.label = label;
    this.now = now;
    this.windowMs = rest.windowMs;
    this.limiter = new RateLimiter({ ...rest, now });
  }

  public take(): boolean {
    const isTaken = this.limiter.take("process");

    if (!isTaken) {
      const now = this.now();

      if (this.warnedAt === null || now - this.warnedAt >= this.windowMs) {
        this.warnedAt = now;
        console.warn(this.label);
      }
    }

    return isTaken;
  }
}

export { ProcessRateLimiter, RateLimiter };
