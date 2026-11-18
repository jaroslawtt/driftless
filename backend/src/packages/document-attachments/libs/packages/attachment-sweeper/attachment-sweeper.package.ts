import { type DocumentAttachmentRepository } from "../../../document-attachment.repository";
import { toSafeLogEntry } from "~/libs/helpers/helpers";
import { type IAttachmentStorage } from "~/libs/packages/attachment-storage/attachment-storage";

type Constructor = {
  // Documents per step of pass 1, files per query of pass 2.
  batchSize: number;
  // Milliseconds from the end of one run to the start of the next.
  interval: number;
  // A file with no row, and a temporary file, older than this go.
  orphanAfter: number;
  repository: Pick<
    DocumentAttachmentRepository,
    | "deleteUnreferencedBefore"
    | "findDocumentIdsWithAttachmentsBefore"
    | "findExistingStorageKeys"
    | "tryWithSweepLock"
  >;
  storage: Pick<
    IAttachmentStorage,
    "delete" | "deleteTemporary" | "list" | "listTemporary"
  >;
  // A row nothing refers to goes once it is older than this.
  unreferencedAfter: number;
  now?: () => Date;
};

type SweepResult = { orphans: number; temporary: number; unreferenced: number };

// What a sweeper from an earlier evaluation of the modules looks like to
// startAttachmentSweeper (`bun --hot`: its class is not this one).
type PreviousSweeper = Pick<AttachmentSweeper, "getNextRunDelay" | "stop">;

// Takes back disk and quota from what nothing uses (ADR-0022, decision 6),
// by the schedule of DocumentTrashPurger: `start` runs it at once (or after
// `delay`) and then `interval` after each run ends, on unref'd timers, so
// runs never overlap in a process; the database lock keeps a second process
// out. Three passes, each in steps that a failure does not end:
// 1. rows older than `unreferencedAfter` that no document and no stored
//    version names: the row goes first, then the file;
// 2. files older than `orphanAfter` that have no row (a crash between the
//    rename and the commit, a deleted user's documents, a failed delete of
//    pass 1 or of a purge);
// 3. temporary files older than `orphanAfter`.
// It locks no `documents` row, so a room's write never waits for it.
class AttachmentSweeper {
  private readonly batchSize: number;

  // Bumped by every start and stop: a run reschedules only while its chain
  // is the current one.
  private chain = 0;

  private readonly interval: number;

  private isStarted = false;

  private nextRunAt: null | number = null;

  private readonly now: () => Date;

  private readonly orphanAfter: number;

  private readonly repository: Constructor["repository"];

  private readonly storage: Constructor["storage"];

  private timer: null | ReturnType<typeof setTimeout> = null;

  private readonly unreferencedAfter: number;

  public constructor({
    batchSize,
    interval,
    now = () => new Date(),
    orphanAfter,
    repository,
    storage,
    unreferencedAfter,
  }: Constructor) {
    this.batchSize = batchSize;
    this.interval = interval;
    this.now = now;
    this.orphanAfter = orphanAfter;
    this.repository = repository;
    this.storage = storage;
    this.unreferencedAfter = unreferencedAfter;
  }

  public getNextRunDelay(): null | number {
    if (!this.isStarted) return null;

    return this.nextRunAt === null
      ? this.interval
      : Math.max(0, this.nextRunAt - performance.now());
  }

  // One run: the three passes under the database lock. Null when another
  // process holds the lock. A step that fails is logged and the rest go on.
  public async sweep(now: Date = this.now()): Promise<null | SweepResult> {
    const locked = await this.repository.tryWithSweepLock(async () => {
      return {
        unreferenced: await this.sweepUnreferenced(now),
        orphans: await this.sweepOrphans(now),
        temporary: await this.sweepTemporary(now),
      };
    });

    return locked === null ? null : locked.result;
  }

  public start(delay = 0): void {
    if (this.isStarted) return;

    this.isStarted = true;
    this.chain += 1;
    this.schedule(this.chain, delay);
  }

  // A run under way finishes; no other follows.
  public stop(): void {
    this.isStarted = false;
    this.chain += 1;
    this.nextRunAt = null;

    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private logFailure(message: string, error: unknown): void {
    console.error(message, toSafeLogEntry(error));
  }

  private async run(chain: number): Promise<void> {
    this.timer = null;
    this.nextRunAt = null;

    try {
      await this.sweep();
    } catch (error: unknown) {
      this.logFailure("Sweeping attachments failed", error);
    }

    if (chain === this.chain) this.schedule(chain, this.interval);
  }

  private schedule(chain: number, delay: number): void {
    this.nextRunAt = performance.now() + delay;
    this.timer = setTimeout(() => {
      void this.run(chain);
    }, delay);
    this.timer.unref();
  }

  private async sweepOrphans(now: Date): Promise<number> {
    const cutoff = now.getTime() - this.orphanAfter;
    let removed = 0;
    let batch: string[] = [];

    const flush = async (): Promise<void> => {
      const keys = batch;
      batch = [];

      try {
        const existing = await this.repository.findExistingStorageKeys(keys);

        for (const key of keys) {
          if (existing.has(key)) continue;

          await this.storage.delete(key);
          removed += 1;
        }
      } catch (error: unknown) {
        this.logFailure("Sweeping files with no row failed", error);
      }
    };

    try {
      for await (const { key, modifiedAt } of this.storage.list()) {
        if (modifiedAt.getTime() >= cutoff) continue;

        batch.push(key);

        if (batch.length >= this.batchSize) await flush();
      }
    } catch (error: unknown) {
      this.logFailure("Listing attachment files failed", error);
    }

    await flush();

    return removed;
  }

  private async sweepTemporary(now: Date): Promise<number> {
    const cutoff = now.getTime() - this.orphanAfter;
    let removed = 0;

    try {
      for await (const { key, modifiedAt } of this.storage.listTemporary()) {
        if (modifiedAt.getTime() >= cutoff) continue;

        try {
          await this.storage.deleteTemporary(key);
          removed += 1;
        } catch (error: unknown) {
          this.logFailure("Deleting a temporary attachment file failed", error);
        }
      }
    } catch (error: unknown) {
      this.logFailure("Listing temporary attachment files failed", error);
    }

    return removed;
  }

  private async sweepUnreferenced(now: Date): Promise<number> {
    const cutoff = new Date(now.getTime() - this.unreferencedAfter);
    let after: null | string = null;
    let removed = 0;

    for (;;) {
      let documentIds: string[];

      try {
        documentIds =
          await this.repository.findDocumentIdsWithAttachmentsBefore({
            after,
            cutoff,
            limit: this.batchSize,
          });
      } catch (error: unknown) {
        this.logFailure("Looking for unreferenced attachments failed", error);

        return removed;
      }

      for (const documentId of documentIds) {
        try {
          const keys = await this.repository.deleteUnreferencedBefore({
            cutoff,
            documentId,
          });

          for (const key of keys) {
            // The row is gone; a file that stays is pass 2's, a day on.
            try {
              await this.storage.delete(key);
            } catch (error: unknown) {
              this.logFailure("Deleting an attachment file failed", error);
            }
          }

          removed += keys.length;
        } catch (error: unknown) {
          this.logFailure("Sweeping a document's attachments failed", error);
        }
      }

      const last = documentIds.at(-1);

      if (documentIds.length < this.batchSize || last === undefined) {
        return removed;
      }

      after = last;
    }
  }
}

const isSweeper = (value: unknown): value is PreviousSweeper => {
  return (
    typeof value === "object" &&
    value !== null &&
    "stop" in value &&
    typeof value.stop === "function" &&
    "getNextRunDelay" in value &&
    typeof value.getNextRunDelay === "function"
  );
};

// As startTrashPurger: starts `sweeper` in place of `previous`, which an
// earlier evaluation of the modules started, taking its schedule so a reload
// adds no run; a previous sweeper already stopped (shutdown) starts nothing.
const startAttachmentSweeper = ({
  previous,
  sweeper,
}: {
  previous: unknown;
  sweeper: Pick<AttachmentSweeper, "start">;
}): void => {
  if (!isSweeper(previous)) {
    sweeper.start();

    return;
  }

  const delay = previous.getNextRunDelay();
  previous.stop();

  if (typeof delay === "number") sweeper.start(delay);
};

export { AttachmentSweeper, startAttachmentSweeper };
