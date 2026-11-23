import { DOCUMENT_TRASH_RETENTION_DAYS } from "@shared/index";
import { type DocumentRepository } from "../../../document.repository";
import { type IDocumentLifecycleListener } from "../../interfaces/interfaces";
import { deleteAttachmentFiles } from "../../helpers/delete-attachment-files/delete-attachment-files.helper";
import { toSafeLogEntry } from "~/libs/helpers/helpers";

const DAY = 86_400_000;

type Constructor = {
  // Removes one attachment file after a batch commits (ADR-0022, decision 6).
  deleteAttachmentFile?: (key: string) => Promise<void>;
  // Rows one DELETE takes at most.
  batchSize: number;
  documentRepository: Pick<DocumentRepository, "deleteTrashedBefore">;
  // Milliseconds from the end of one run to the start of the next.
  interval: number;
  // The clock the 30 days count against.
  now?: () => Date;
};

// What a purger from an earlier evaluation of the modules looks like to
// startTrashPurger: `bun --hot` evaluates them again, so its class is not
// this one and `instanceof` cannot tell.
type PreviousTrashPurger = Pick<
  DocumentTrashPurger,
  "getNextRunDelay" | "stop"
>;

// Deletes for good the documents in Trash for over
// DOCUMENT_TRASH_RETENTION_DAYS (ADR-0011, decision 7), in batches of
// `batchSize` until a batch comes back short. Their share link and members
// go by cascade (ADR-0008, decision 6). A document in Trash has no open
// room, but a closed room may still keep its unsaved state and history
// timer, so each batch's ids go to `onDocumentsPurged`, as an owner's
// purge does.
//
// `start` runs it at once (or after `delay`) and then `interval` after
// each run ends, on unref'd timers, so a timer alone keeps no process
// alive. A run never overlaps the previous one: the next timer is set
// when a run ends, not on a fixed beat. A failed run is logged and the
// next one comes at the next interval.
class DocumentTrashPurger {
  private readonly batchSize: number;

  // Bumped by every start and stop: a run reschedules only while its chain
  // is still the current one, so a run that outlives a stop (and a start
  // after it) sets no second timer.
  private chain = 0;

  private readonly deleteAttachmentFile: Constructor["deleteAttachmentFile"];

  private readonly documentRepository: Constructor["documentRepository"];

  private readonly interval: number;

  // Told which documents a batch deleted, so the room registry forgets what
  // a closed room kept for them. Set by the collaboration barrel.
  private lifecycleListener: Pick<
    IDocumentLifecycleListener,
    "onDocumentsPurged"
  > | null = null;

  private isStarted = false;

  // performance.now() of the next run while a timer waits for it.
  private nextRunAt: null | number = null;

  private readonly now: () => Date;

  private timer: null | ReturnType<typeof setTimeout> = null;

  public constructor({
    batchSize,
    deleteAttachmentFile,
    documentRepository,
    interval,
    now = () => new Date(),
  }: Constructor) {
    this.batchSize = batchSize;
    this.deleteAttachmentFile = deleteAttachmentFile;
    this.documentRepository = documentRepository;
    this.interval = interval;
    this.now = now;
  }

  public setLifecycleListener(
    listener: Pick<IDocumentLifecycleListener, "onDocumentsPurged">,
  ): void {
    this.lifecycleListener = listener;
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

  // Deletes what was trashed before `now` less the retention, and returns
  // how many rows went. The cutoff is fixed for the whole run.
  public async purgeExpired(now: Date = this.now()): Promise<number> {
    const cutoff = new Date(
      now.getTime() - DOCUMENT_TRASH_RETENTION_DAYS * DAY,
    );
    let total = 0;
    let deleted = 0;

    do {
      const storageKeys: string[] = [];

      const ids = await this.documentRepository.deleteTrashedBefore({
        cutoff,
        limit: this.batchSize,
        ...(this.deleteAttachmentFile === undefined ? {} : { storageKeys }),
      });

      deleted = ids.length;

      if (this.deleteAttachmentFile !== undefined) {
        await deleteAttachmentFiles(this.deleteAttachmentFile, storageKeys);
      }

      // A failing listener is logged and never cancels the batch or the run.
      if (ids.length > 0 && this.lifecycleListener !== null) {
        try {
          await this.lifecycleListener.onDocumentsPurged(ids);
        } catch (error: unknown) {
          console.error(
            "Telling the rooms about purged documents failed",
            toSafeLogEntry(error),
          );
        }
      }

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
      console.error(
        "Purging documents from Trash failed",
        toSafeLogEntry(error),
      );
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

const isTrashPurger = (value: unknown): value is PreviousTrashPurger => {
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
const startTrashPurger = ({
  previous,
  purger,
}: {
  previous: unknown;
  purger: Pick<DocumentTrashPurger, "start">;
}): void => {
  if (!isTrashPurger(previous)) {
    purger.start();

    return;
  }

  const delay = previous.getNextRunDelay();
  previous.stop();

  if (typeof delay === "number") {
    purger.start(delay);
  }
};

export { DocumentTrashPurger, startTrashPurger };
