import { NotificationLimit } from "@shared/index";
import { type NotificationRepository } from "../../../notification.repository";
import { toSafeLogEntry } from "~/libs/helpers/helpers";

const DAY = 86_400_000;

type Constructor = {
  // Rows one DELETE takes at most.
  batchSize: number;
  // Milliseconds from the end of one run to the start of the next.
  interval: number;
  // The clock the retention counts against.
  now?: () => Date;
  repository: Pick<NotificationRepository, "deleteExpired">;
};

// What a purger from an earlier evaluation of the modules looks like to
// startNotificationPurger: `bun --hot` evaluates them again, so its class
// is not this one and `instanceof` cannot tell.
type PreviousNotificationPurger = Pick<
  NotificationPurger,
  "getNextRunDelay" | "stop"
>;

// Deletes read notifications `READ_RETENTION_DAYS` after `read_at` and
// unread ones `UNREAD_RETENTION_DAYS` after `last_at` (ADR-0021, decision 9),
// in batches of `batchSize` until a batch comes back short.
//
// `start` runs it at once (or after `delay`) and then `interval` after each
// run ends, on unref'd timers, so a timer alone keeps no process alive. A
// run never overlaps the previous one: the next timer is set when a run
// ends, not on a fixed beat. A failed run is logged and the next one comes
// at the next interval. Built on DocumentTrashPurger's chain.
class NotificationPurger {
  private readonly batchSize: number;

  // Bumped by every start and stop: a run reschedules only while its chain
  // is still the current one, so a run that outlives a stop (and a start
  // after it) sets no second timer.
  private chain = 0;

  private readonly interval: number;

  private isStarted = false;

  // performance.now() of the next run while a timer waits for it.
  private nextRunAt: null | number = null;

  private readonly now: () => Date;

  private readonly repository: Constructor["repository"];

  private timer: null | ReturnType<typeof setTimeout> = null;

  public constructor({
    batchSize,
    interval,
    now = () => new Date(),
    repository,
  }: Constructor) {
    this.batchSize = batchSize;
    this.interval = interval;
    this.now = now;
    this.repository = repository;
  }

  // Milliseconds until the next run while started, null once stopped. A
  // run under way has the next one an interval after it ends.
  public getNextRunDelay(): null | number {
    if (!this.isStarted) {
      return null;
    }

    return this.nextRunAt === null
      ? this.interval
      : Math.max(0, this.nextRunAt - performance.now());
  }

  // Deletes what is past its retention at `now`, and returns how many rows
  // went. The cutoffs are fixed for the whole run.
  public async purgeExpired(now: Date = this.now()): Promise<number> {
    const readCutoff = new Date(
      now.getTime() - NotificationLimit.READ_RETENTION_DAYS * DAY,
    );
    const unreadCutoff = new Date(
      now.getTime() - NotificationLimit.UNREAD_RETENTION_DAYS * DAY,
    );
    let total = 0;
    let deleted = 0;

    do {
      deleted = await this.repository.deleteExpired({
        limit: this.batchSize,
        readCutoff,
        unreadCutoff,
      });
      total += deleted;
    } while (deleted >= this.batchSize);

    return total;
  }

  public start(delay = 0): void {
    if (this.isStarted) {
      return;
    }

    this.isStarted = true;
    this.chain += 1;
    this.schedule(this.chain, delay);
  }

  // A run already under way finishes; no other follows.
  public stop(): void {
    this.isStarted = false;
    this.chain += 1;
    this.nextRunAt = null;

    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private async run(chain: number): Promise<void> {
    this.timer = null;
    this.nextRunAt = null;

    try {
      await this.purgeExpired();
    } catch (error: unknown) {
      console.error("Purging notifications failed", toSafeLogEntry(error));
    }

    // Stopped meanwhile, or stopped and started again: that chain goes on.
    if (chain === this.chain) {
      this.schedule(chain, this.interval);
    }
  }

  private schedule(chain: number, delay: number): void {
    this.nextRunAt = performance.now() + delay;
    this.timer = setTimeout(() => {
      void this.run(chain);
    }, delay);
    this.timer.unref();
  }
}

const isNotificationPurger = (
  value: unknown,
): value is PreviousNotificationPurger => {
  return (
    typeof value === "object" &&
    value !== null &&
    "stop" in value &&
    typeof value.stop === "function" &&
    "getNextRunDelay" in value &&
    typeof value.getNextRunDelay === "function"
  );
};

// Starts `purger` in place of `previous`, the purger an earlier evaluation
// of the modules started (`bun --hot` keeps its timer running): that one
// stops and this one takes its schedule, so a reload adds no run. A
// previous purger already stopped means the process is shutting down
// (shutDown in src/index.ts is the only caller of stop): a reload in those
// 10 s starts nothing. Anything else in `previous` (nothing on a cold
// start) starts it at once.
const startNotificationPurger = ({
  previous,
  purger,
}: {
  previous: unknown;
  purger: Pick<NotificationPurger, "start">;
}): void => {
  if (!isNotificationPurger(previous)) {
    purger.start();

    return;
  }

  const delay = previous.getNextRunDelay();
  previous.stop();

  if (typeof delay === "number") {
    purger.start(delay);
  }
};

export { NotificationPurger, startNotificationPurger };
