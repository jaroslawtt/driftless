import { OfflineSnapshotRule } from "../constants/constants";
import {
  type OfflineSnapshotInput,
  type OfflineSnapshotWriteResult,
} from "../types/types";

type OfflineSnapshotWriter = {
  // The document was opened online and synced: writes at once, the snapshot
  // counts as opened now.
  open: () => void;
  // The document changed: a write follows, at most one per interval.
  schedule: () => void;
  // The page is hidden or left: a pending write goes now.
  flush: () => void;
  // The page is gone: nothing more is written.
  dispose: () => void;
  // Like `dispose`, and settles when the write already in flight has ended,
  // so a deletion that follows cannot be undone by it.
  stop: () => Promise<void>;
};

type Constructor = {
  // Encodes the page's Y.Doc and reads what goes with it, at the time of
  // the write; null when there is nothing to keep (the user's switch is not
  // the writer's business: `save` checks it).
  collect: (
    isOpening: boolean,
  ) => null | Omit<OfflineSnapshotInput, "isOpening"> | undefined;
  save: (input: OfflineSnapshotInput) => Promise<OfflineSnapshotWriteResult>;
  // After the first snapshot was written.
  onFirstWritten?: () => void;
  interval?: number;
};

// Writes the page's snapshot (ADR-0023, decision 2): after the first sync,
// then at most once per `interval` while the document changes, and when the
// page is hidden or left. Plain TypeScript, no React: one write in flight at
// a time (a change meanwhile makes one more after it), a failed write is the
// store's console.warn and never throws into the editor.
const createOfflineSnapshotWriter = ({
  collect,
  save,
  onFirstWritten,
  interval = OfflineSnapshotRule.WRITE_INTERVAL,
}: Constructor): OfflineSnapshotWriter => {
  let isDisposed = false;
  let isDirty = false;
  let isOpening = false;
  let isWriting = false;
  let hasWritten = false;
  let lastWriteAt = Number.NEGATIVE_INFINITY;
  let timer: null | ReturnType<typeof setTimeout> = null;
  let inFlight: Promise<void> = Promise.resolve();

  const clearTimer = (): void => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const write = (): Promise<void> => {
    if (isDisposed || isWriting || !isDirty) {
      return Promise.resolve();
    }

    inFlight = run();

    return inFlight;
  };

  const run = async (): Promise<void> => {
    clearTimer();
    isWriting = true;
    isDirty = false;

    const opening = isOpening;

    isOpening = false;

    try {
      const collected = collect(opening);

      if (collected !== null && collected !== undefined) {
        lastWriteAt = Date.now();

        const result = await save({ ...collected, isOpening: opening });

        if (result === "written" && !hasWritten) {
          hasWritten = true;
          onFirstWritten?.();
        }
      }
    } catch (error) {
      console.warn("Offline snapshot was not written:", error);
    } finally {
      isWriting = false;
    }

    if (isDirty && !isDisposed) {
      plan();
    }
  };

  const plan = (): void => {
    if (timer !== null || isWriting || isDisposed) {
      return;
    }

    const wait = Math.max(0, lastWriteAt + interval - Date.now());

    timer = setTimeout(() => {
      timer = null;
      void write();
    }, wait);
  };

  return {
    open: (): void => {
      isDirty = true;
      isOpening = true;
      void write();
    },
    schedule: (): void => {
      isDirty = true;
      plan();
    },
    flush: (): void => {
      if (isDirty) {
        void write();
      }
    },
    dispose: (): void => {
      isDisposed = true;
      clearTimer();
    },
    stop: (): Promise<void> => {
      isDisposed = true;
      clearTimer();

      return inFlight;
    },
  };
};

export { createOfflineSnapshotWriter, type OfflineSnapshotWriter };
