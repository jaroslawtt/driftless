import { toSafeLogEntry } from "~/libs/helpers/helpers";

type Timer = ReturnType<typeof setTimeout>;

// Automatic history points (ADR-0017, decision 3), in milliseconds: a point
// `idleDelay` after the last accepted change, or `maxDelay` after the first
// change not yet covered by a point, whichever comes first. A failed capture
// is retried after `retryDelay`, at most `maxAttempts` times in a row.
type HistorySchedulerTiming = {
  idleDelay: number;
  maxAttempts: number;
  maxDelay: number;
  retryDelay: number;
};

type Constructor = {
  // Captures the persisted content of one document; throws when the point
  // could not be recorded. Deduplication and retention live behind it.
  capture: (
    documentId: string,
    reason: "changed" | "opened",
  ) => Promise<unknown>;
  timing: HistorySchedulerTiming;
};

type Entry = {
  attempts: number;
  idleTimer: null | Timer;
  maxTimer: null | Timer;
  // Changed content (or an unchecked open) is not yet covered by a point.
  pending: "changed" | "opened" | null;
  running: Promise<void> | null;
};

// Plans the automatic points of the documents this process has rooms for.
// State is in memory and one entry per document: an entry exists only while
// a timer is armed, a capture runs or work is pending, so nothing leaks, and
// a restart is covered by `noteOpened` (the next room open checks whether
// the stored content has a point). Timers are unref'd.
class HistoryScheduler {
  private readonly capture: Constructor["capture"];

  private readonly entries = new Map<string, Entry>();

  private isStopped = false;

  private readonly timing: HistorySchedulerTiming;

  public constructor({ capture, timing }: Constructor) {
    this.capture = capture;
    this.timing = timing;
  }

  public get size(): number {
    return this.entries.size;
  }

  // An accepted edit: the idle timer restarts, the max timer starts when no
  // edit is waiting for a point yet.
  public noteChange(documentId: string): void {
    if (this.isStopped) return;
    const entry = this.entryOf(documentId);
    entry.pending = "changed";
    entry.attempts = 0;
    this.arm(documentId, entry, "idleTimer", this.timing.idleDelay);
    if (entry.maxTimer === null)
      this.arm(documentId, entry, "maxTimer", this.timing.maxDelay);
  }

  // A room opened: after a crash or restart the stored content may be ahead
  // of the last point. Edits already pending are not downgraded.
  public noteOpened(documentId: string): void {
    if (this.isStopped) return;
    const existing = this.entries.get(documentId);
    if (existing !== undefined && existing.pending !== null) return;
    const entry = this.entryOf(documentId);
    entry.pending = "opened";
    this.arm(documentId, entry, "idleTimer", this.timing.idleDelay);
  }

  // The room closed after its final write: record what is pending now.
  // Never rejects; a failure is logged and the work is dropped, since no
  // room is left to make another change that would re-arm it.
  public async settle(documentId: string): Promise<void> {
    const entry = this.entries.get(documentId);
    if (entry === undefined) return;
    this.clearTimers(entry);
    await entry.running;
    if (entry.pending !== null) {
      entry.attempts = this.timing.maxAttempts - 1;
      await this.run(documentId, entry);
    }
    this.release(documentId, entry);
  }

  public forget(documentId: string): void {
    const entry = this.entries.get(documentId);
    if (entry === undefined) return;
    this.clearTimers(entry);
    entry.pending = null;
    this.release(documentId, entry);
  }

  public stop(): void {
    this.isStopped = true;
    for (const entry of this.entries.values()) {
      this.clearTimers(entry);
      entry.pending = null;
    }
    this.entries.clear();
  }

  private arm(
    documentId: string,
    entry: Entry,
    which: "idleTimer" | "maxTimer",
    delay: number,
  ): void {
    const previous = entry[which];
    if (previous !== null) clearTimeout(previous);
    const timer = setTimeout(() => {
      entry[which] = null;
      void this.fire(documentId, entry);
    }, delay);
    timer.unref?.();
    entry[which] = timer;
  }

  private clearTimers(entry: Entry): void {
    for (const timer of [entry.idleTimer, entry.maxTimer]) {
      if (timer !== null) clearTimeout(timer);
    }
    entry.idleTimer = null;
    entry.maxTimer = null;
  }

  private entryOf(documentId: string): Entry {
    let entry = this.entries.get(documentId);
    if (entry === undefined) {
      entry = {
        attempts: 0,
        idleTimer: null,
        maxTimer: null,
        pending: null,
        running: null,
      };
      this.entries.set(documentId, entry);
    }
    return entry;
  }

  private async fire(documentId: string, entry: Entry): Promise<void> {
    this.clearTimers(entry);
    if (this.entries.get(documentId) !== entry) return;
    if (entry.running !== null) {
      // A capture is out and reads what is persisted now; what was accepted
      // since gets its own point once that capture ends.
      await entry.running;
      if (entry.pending !== null && entry.idleTimer === null && !this.isStopped)
        this.arm(documentId, entry, "idleTimer", this.timing.idleDelay);
      this.release(documentId, entry);
      return;
    }
    await this.run(documentId, entry);
    this.release(documentId, entry);
  }

  private release(documentId: string, entry: Entry): void {
    if (
      entry.pending === null &&
      entry.idleTimer === null &&
      entry.maxTimer === null &&
      entry.running === null &&
      this.entries.get(documentId) === entry
    ) {
      this.entries.delete(documentId);
    }
  }

  private async run(documentId: string, entry: Entry): Promise<void> {
    if (entry.running !== null) {
      // A capture is out; its outcome re-arms anything that changed since.
      await entry.running;
      return;
    }
    const reason = entry.pending;
    if (reason === null) return;
    // Edits accepted from here on belong to a later point.
    entry.pending = null;
    entry.running = (async () => {
      // Let the assignment happen before a synchronous failure reaches finally.
      await Promise.resolve();
      try {
        await this.capture(documentId, reason);
        entry.attempts = 0;
      } catch (error: unknown) {
        console.error(
          "Collaboration history could not record a point",
          toSafeLogEntry(error),
        );
        entry.attempts += 1;
        if (entry.attempts < this.timing.maxAttempts && !this.isStopped) {
          // Keep the stronger reason and try again later.
          entry.pending = entry.pending ?? reason;
          if (entry.idleTimer === null)
            this.arm(documentId, entry, "idleTimer", this.timing.retryDelay);
        }
      } finally {
        entry.running = null;
      }
    })();
    await entry.running;
  }
}

export { HistoryScheduler, type HistorySchedulerTiming };
