import { TokenBucket } from "~/libs/packages/token-bucket/token-bucket";

type Constructor = {
  now?: () => number;
  perMinute: number;
};

// A bucket full again after a minute is the same as none: idle ones go.
const BUCKET_IDLE_MS = 60_000;

// One token bucket per user in this process, refilled at `perMinute` a
// minute (ADR-0021, decision 8; several processes share the limit one by
// one, as the comments' do, ADR-0019).
class UserRateLimiter {
  // Seconds until one more request is allowed at the refill rate.
  public readonly retryAfterSeconds: number;

  private readonly buckets = new Map<
    string,
    { bucket: TokenBucket; usedAt: number }
  >();

  private readonly now: () => number;

  private readonly perMinute: number;

  private sweptAt: number;

  public constructor({ now = Date.now, perMinute }: Constructor) {
    this.now = now;
    this.perMinute = perMinute;
    this.retryAfterSeconds = Math.ceil(60 / perMinute);
    this.sweptAt = now();
  }

  // Spends one token of the user's bucket; false when none is left.
  public take(userId: string): boolean {
    const now = this.now();

    if (now - this.sweptAt >= BUCKET_IDLE_MS) {
      for (const [id, { usedAt }] of this.buckets) {
        if (now - usedAt >= BUCKET_IDLE_MS) this.buckets.delete(id);
      }

      this.sweptAt = now;
    }

    const entry = this.buckets.get(userId) ?? {
      bucket: new TokenBucket({
        capacity: this.perMinute,
        now: this.now,
        rate: this.perMinute / 60,
      }),
      usedAt: now,
    };

    entry.usedAt = now;
    this.buckets.set(userId, entry);

    return entry.bucket.take(1);
  }
}

export { UserRateLimiter };
