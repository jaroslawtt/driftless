import { type Doc, encodeStateAsUpdate } from "yjs";
import { LocalCopyRule } from "./libs/constants/constants";
import { warnLocalCopiesUnavailable } from "./libs/helpers/helpers";
import {
  announceTakenLocalCopies,
  listenForTakenLocalCopy,
  type TakenListener,
} from "./libs/packages/local-copy-notice/local-copy-notice";
import {
  adoptLocalCopies,
  appendLocalUpdates,
  createLocalCopy,
  deleteLocalCopies,
  deleteLocalCopy,
} from "./libs/packages/local-copy-store/local-copy-store";
import {
  type LocalCopyInput,
  type LocalCopyKey,
  type LocalCopyRevision,
  type LocalCopyState,
  type LocalCopyWriter,
} from "./libs/types/types";

const toRevision = ({
  userId,
  documentKey,
  pageId,
  revision,
}: LocalCopyRevision): LocalCopyRevision => {
  return { userId, documentKey, pageId, revision };
};

// The local copy of one editor page's unconfirmed changes (ADR-0014 and its
// «Уточнение 2026-10-27»), written in order: every operation waits for the
// one before it. The record is made only when a change of this tab is still
// unacknowledged CREATE_DELAY later (at once when the page asks: the
// connection dropped, the page is left), and gets every later update of the
// Y.Doc until the room has acknowledged everything.
const createLocalCopyWriter = ({
  key,
  document,
  knownClientIds,
  schemaVersion,
  onStateChange,
  createDelay = LocalCopyRule.CREATE_DELAY,
}: {
  key: LocalCopyKey;
  document: Doc;
  knownClientIds: Set<number>;
  schemaVersion: string;
  onStateChange: (state: LocalCopyState) => void;
  createDelay?: number;
}): LocalCopyWriter => {
  let queue = Promise.resolve();
  let pending = 0;
  // Whether the page's record is in the store, as the operations queued so
  // far leave it.
  let exists = false;
  // Discarded by the user, or closed for another user's session: nothing
  // more is written.
  let isStopped = false;
  let stopListening: (() => void) | null = null;
  // Counts remove, discard and close: a write queued before one of them
  // does not make the record again.
  let removals = 0;
  let writtenClientIds = -1;
  let buffer: Uint8Array[] = [];
  let isFlushQueued = false;
  let createTimer: null | ReturnType<typeof setTimeout> = null;
  let read: LocalCopyRevision[] = [];
  let state: LocalCopyState = { hasCopy: false };

  const hasCopy = (): boolean => exists || read.length > 0;

  const report = (): void => {
    if (state.hasCopy !== hasCopy()) {
      state = { hasCopy: hasCopy() };
      onStateChange(state);
    }
  };

  const enqueue = (task: () => Promise<void>): Promise<void> => {
    pending += 1;
    queue = queue
      .then(task)
      .catch(warnLocalCopiesUnavailable)
      .finally(() => {
        pending -= 1;
      });

    return queue;
  };

  const getInput = (): LocalCopyInput => {
    writtenClientIds = knownClientIds.size;

    return {
      ...key,
      base: encodeStateAsUpdate(document),
      knownClientIds: [...knownClientIds],
      schemaVersion,
    };
  };

  // A failed write leaves no record the page can count on.
  const settle = (isWritten: boolean): void => {
    if (!isWritten) {
      exists = false;
    }

    report();
  };

  const cancelCreate = (): void => {
    if (createTimer !== null) {
      clearTimeout(createTimer);
      createTimer = null;
    }
  };

  const startCreate = (): void => {
    cancelCreate();
    exists = true;
    buffer = [];

    const generation = removals;

    void enqueue(async () => {
      // The room acknowledged everything (or the user discarded) before
      // the record was written.
      if (generation !== removals) {
        return;
      }

      settle(await createLocalCopy(getInput()));
    });
  };

  // Updates that arrive while a write is out go together in the next one,
  // so a slow disk never builds a queue of single updates.
  const queueFlush = (): void => {
    if (isFlushQueued) {
      return;
    }

    isFlushQueued = true;

    const generation = removals;

    void enqueue(async () => {
      isFlushQueued = false;

      const updates = buffer;

      buffer = [];

      // Removed on purpose since: the room has them.
      if (generation !== removals) {
        return;
      }

      if (
        await appendLocalUpdates({
          key,
          updates,
          knownClientIds: [...knownClientIds],
        })
      ) {
        settle(true);

        return;
      }

      // The record is gone (another tab took it over, an earlier write
      // failed) or this write failed: made anew with the whole Y.Doc,
      // unless the page removed it on purpose meanwhile.
      if (generation === removals) {
        startCreate();
      }
    });
  };

  const listener: TakenListener = {
    key,
    onTaken: () => {
      // Another page took this record over (it read it while this page was
      // idle) or deleted it: this page's changes are still unconfirmed, so
      // the record is written again. A closed writer writes nothing more:
      // the record is the other page's now, so this one no longer counts
      // as written.
      if (isStopped) {
        exists = false;
        return;
      }

      if (exists) {
        startCreate();
      }
    },
  };

  const removeAll = async (taken: LocalCopyRevision[]): Promise<void> => {
    await deleteLocalCopy(key);

    if (taken.length > 0) {
      announceTakenLocalCopies(
        (await deleteLocalCopies(taken)) ?? [],
        listener,
      );
    }
  };

  const forget = (): Promise<void> => {
    cancelCreate();
    exists = false;
    removals += 1;
    buffer = [];

    const taken = read;

    read = [];
    report();

    return enqueue(() => removeAll(taken));
  };

  return {
    adopt: ({ applied, rejected }): void => {
      if (isStopped || applied.length + rejected.length === 0) {
        return;
      }

      const generation = removals;
      const dropped = rejected.map(toRevision);

      // Nothing applied: the records Yjs could not read go, and the page
      // has no copy to make.
      if (applied.length === 0) {
        void enqueue(async () => {
          if (generation === removals) {
            announceTakenLocalCopies(
              (await deleteLocalCopies(dropped)) ?? [],
              listener,
            );
          }
        });

        return;
      }

      cancelCreate();
      read = applied.map(toRevision);
      exists = true;
      report();

      const taken = [...read, ...dropped];

      void enqueue(async () => {
        if (generation !== removals) {
          return;
        }

        const deleted = await adoptLocalCopies({
          own: getInput(),
          read: taken,
        });

        settle(deleted !== null);
        announceTakenLocalCopies(deleted ?? [], listener);
      });
    },
    save: (update): void => {
      if (isStopped) {
        return;
      }

      // The record will be the whole Y.Doc, with this update.
      if (!exists) {
        createTimer ??= setTimeout(() => {
          createTimer = null;
          startCreate();
        }, createDelay);

        return;
      }

      if (update !== null) {
        buffer.push(update);
      } else if (writtenClientIds === knownClientIds.size) {
        return;
      }

      writtenClientIds = knownClientIds.size;
      queueFlush();
    },
    createNow: (): void => {
      if (createTimer !== null && !isStopped) {
        startCreate();
      }
    },
    remove: (): void => {
      if (isStopped || (!hasCopy() && createTimer === null)) {
        return;
      }

      void forget();
    },
    discard: (): Promise<void> => {
      isStopped = true;

      return forget();
    },
    close: (): void => {
      if (isStopped) {
        return;
      }

      // What the page wrote before the session changed hands is the first
      // user's, and goes into their record: a record waiting for its second
      // is made now, buffered updates are written; then nothing more.
      if (createTimer !== null) {
        startCreate();
      } else if (exists && buffer.length > 0) {
        queueFlush();
      }

      isStopped = true;
    },
    hasCopy,
    isWritten: (): boolean =>
      exists && createTimer === null && buffer.length === 0 && pending === 0,
    attach: (): void => {
      stopListening ??= listenForTakenLocalCopy(listener);
    },
    detach: (): void => {
      stopListening?.();
      stopListening = null;
    },
  };
};

export { createLocalCopyWriter };
