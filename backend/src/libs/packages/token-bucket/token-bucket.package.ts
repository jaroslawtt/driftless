type Constructor = {
  // The most that can be spent at once.
  capacity: number;
  now?: () => number;
  // Refilled per second.
  rate: number;
};

// A token bucket: `capacity` to spend at once, refilled at `rate` per
// second. take() spends and answers whether there was enough.
class TokenBucket {
  private readonly capacity: number;

  private readonly now: () => number;

  private readonly rate: number;

  private tokens: number;

  private updatedAt: number;

  public constructor({ capacity, now = Date.now, rate }: Constructor) {
    this.capacity = capacity;
    this.now = now;
    this.rate = rate;
    this.tokens = capacity;
    this.updatedAt = now();
  }

  // Whether `amount` could be taken now; nothing is spent.
  public peek(amount: number): boolean {
    this.refill();

    return amount <= this.tokens;
  }

  public take(amount: number): boolean {
    this.refill();

    if (amount > this.tokens) {
      return false;
    }

    this.tokens -= amount;

    return true;
  }

  private refill(): void {
    const now = this.now();

    this.tokens = Math.min(
      this.capacity,
      this.tokens + ((now - this.updatedAt) / 1000) * this.rate,
    );
    this.updatedAt = now;
  }
}

export { TokenBucket };
