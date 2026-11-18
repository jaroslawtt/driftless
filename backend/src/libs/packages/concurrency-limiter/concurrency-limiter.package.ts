type Constructor = {
  // Runs at once for one key (a user).
  perKey: number;
  // Runs at once in the whole process.
  perProcess: number;
};

type Refusal = "key" | "process";

type Acquisition =
  | { release: () => void; type: "acquired" }
  | { reason: Refusal; type: "refused" };

// A count of runs in progress, per key and for the process (ADR-0025,
// decision 7). Not a token bucket: a bucket never gets its token back when
// the work ends, and a stream that ends, fails or is cut by the client has to
// give its place back. `tryAcquire` answers a release function that frees the
// place once, however often it is called.
class ConcurrencyLimiter {
  private readonly perKey: number;

  private readonly perProcess: number;

  private running = 0;

  private readonly runningByKey = new Map<string, number>();

  public constructor({ perKey, perProcess }: Constructor) {
    this.perKey = perKey;
    this.perProcess = perProcess;
  }

  // Whether `tryAcquire` would succeed now, taking nothing (a preflight): why
  // not, or null. The key's own limit is checked first.
  public canAcquire(key: string): null | Refusal {
    if ((this.runningByKey.get(key) ?? 0) >= this.perKey) {
      return "key";
    }

    return this.running >= this.perProcess ? "process" : null;
  }

  public tryAcquire(key: string): Acquisition {
    const reason = this.canAcquire(key);

    if (reason !== null) {
      return { reason, type: "refused" };
    }

    this.running += 1;
    this.runningByKey.set(key, (this.runningByKey.get(key) ?? 0) + 1);

    let isReleased = false;

    return {
      type: "acquired",
      release: () => {
        if (isReleased) {
          return;
        }

        isReleased = true;
        this.running -= 1;

        const left = (this.runningByKey.get(key) ?? 1) - 1;

        if (left <= 0) {
          this.runningByKey.delete(key);
        } else {
          this.runningByKey.set(key, left);
        }
      },
    };
  }
}

export { type Acquisition, ConcurrencyLimiter, type Refusal };
