import { type Doc, encodeStateAsUpdate } from "yjs";
import {
  LOCAL_COPY_DOCUMENT_KEY_PREFIX,
  LocalCopyRule,
} from "./libs/constants/constants";
import { warnLocalCopiesUnavailable } from "./libs/helpers/helpers";
import {
  announceLocalCopiesChanged,
  announceSignedOut,
  announceTakenLocalCopies,
  type ChangeListener,
  listenForLocalCopyChanges as listenForChanges,
  listenForTakenLocalCopy,
  type TakenListener,
} from "./libs/packages/local-copy-notice/local-copy-notice";
import {
  adoptLocalCopies,
  appendLocalUpdates,
  countUserLocalCopies,
  createLocalCopy,
  deleteLastUser,
  deleteLocalCopies,
  deleteUserLocalCopies,
  discardLocalCopies,
  moveLocalCopy,
  readDocumentIdsWithLocalCopies as readDocumentIds,
  readPendingDraftIds,
  readLastUser,
  readLocalCopiesOrNull,
  refreshLastUser,
  writeLastUser,
} from "./libs/packages/local-copy-store/local-copy-store";
import {
  type LocalCopy,
  type LocalCopyCollection,
  type LocalCopyDraft,
  type LocalCopyInput,
  type LocalCopyKey,
  type LocalCopyRevision,
  type LocalCopyState,
  type LocalCopyWriter,
} from "./libs/types/types";

// A record of a stored document, which the Documents screen marks; a
// draft's has no row there.
const isDocumentKey = ({ documentKey }: LocalCopyKey): boolean => {
  return documentKey.startsWith(LOCAL_COPY_DOCUMENT_KEY_PREFIX);
};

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
//
// A new document's draft writes under `draft:<id>` with its draft fields
// (setDraft), and once POST /documents created the document its record
// moves under `document:<id>` (moveTo) and lives on as a document's. Every
// operation writes under the key it was queued with: one queued before the
// move writes the draft's record, which the move then carries over.
const createLocalCopyWriter = ({
  key: initialKey,
  document,
  knownClientIds,
  schemaVersion,
  getGeneration = (): null => null,
  onStateChange,
  onSignedOut,
  createDelay = LocalCopyRule.CREATE_DELAY,
}: {
  key: LocalCopyKey;
  document: Doc;
  knownClientIds: Set<number>;
  schemaVersion: string;
  // The generation of the document the page's Y.Doc belongs to, as the page
  // knows it when a record is made (ADR-0017, decision 6); null until the
  // first ticket names it. The record carries it, so a later page can tell a
  // copy of an earlier generation from one it may send.
  getGeneration?: () => null | string;
  onStateChange: (state: LocalCopyState) => void;
  // The writer's user signed out, in this tab or another (heard while
  // attached): the writer has stopped for good, and the page says so.
  onSignedOut?: () => void;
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
  let isSignedOut = false;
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
  let key = initialKey;
  // A draft's fields, as the record should hold them; undefined for a
  // stored document's record, and once the draft's moved under its id.
  let draft: LocalCopyDraft | undefined;

  const hasCopy = (): boolean => exists || read.length > 0;

  // The user's documents with a record changed (ADR-0014, decision 9): the
  // Documents screen reads them again. Not for a draft's record alone.
  const announceChanged = (keys: readonly LocalCopyKey[]): void => {
    if (keys.some(isDocumentKey)) {
      announceLocalCopiesChanged(initialKey.userId);
    }
  };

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

  const getInput = (target: LocalCopyKey): LocalCopyInput => {
    writtenClientIds = knownClientIds.size;

    const generation = getGeneration();

    return {
      ...target,
      base: encodeStateAsUpdate(document),
      knownClientIds: [...knownClientIds],
      schemaVersion,
      ...(generation === null ? {} : { generation }),
      ...(draft === undefined || target !== key ? {} : { draft }),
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
    const target = key;

    void enqueue(async () => {
      // The room acknowledged everything (or the user discarded) before
      // the record was written.
      if (generation !== removals) {
        return;
      }

      const isWritten = await createLocalCopy(getInput(target));

      settle(isWritten);

      if (isWritten) {
        announceChanged([target]);
      }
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
    const target = key;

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
          key: target,
          updates,
          knownClientIds: [...knownClientIds],
          draft: target === key ? draft : undefined,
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
    key: initialKey,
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
    onSignedOut: () => {
      // The user signed out (ADR-0014, decision 7), in this tab or another:
      // nothing more is written, and the page's record goes, with those it
      // read or holds. Sign out deleted them already; a write of this page
      // that committed after it is deleted here. The page is told once:
      // the writer does not start again, a reload makes a new one.
      if (isSignedOut) {
        return;
      }

      isSignedOut = true;
      isStopped = true;
      // Unannounced: the Documents screen of the user heard the sign-out
      // and drops its marks itself.
      void forget(read, false);
      onSignedOut?.();
    },
  };

  // The own record and the records taken go in one transaction: a read in
  // between (Back to the original document, its 404 page) would otherwise
  // find the taken records with the own one gone and offer them again.
  // `hadRecord`: the page's own record was made or queued; else only the
  // records taken can have gone, and nothing changed without them.
  const removeAll = async (
    target: LocalCopyKey,
    taken: LocalCopyRevision[],
    { hadRecord, isAnnounced }: { hadRecord: boolean; isAnnounced: boolean },
  ): Promise<void> => {
    const deleted = await discardLocalCopies({ own: target, read: taken });

    if (taken.length > 0) {
      announceTakenLocalCopies(deleted ?? [], listener);
    }

    if (isAnnounced && deleted !== null) {
      announceChanged(hadRecord ? [target, ...deleted] : deleted);
    }
  };

  const forget = (
    records: readonly LocalCopyRevision[] = read,
    isAnnounced = true,
  ): Promise<void> => {
    const hadRecord = exists;

    cancelCreate();
    exists = false;
    removals += 1;
    buffer = [];

    const taken = records.map(toRevision);
    const target = key;

    read = [];
    report();

    return enqueue(() => removeAll(target, taken, { hadRecord, isAnnounced }));
  };

  return {
    adopt: ({ applied, rejected, draft: adopted }): void => {
      if (isStopped || applied.length + rejected.length === 0) {
        return;
      }

      draft = adopted ?? draft;

      const generation = removals;
      const dropped = rejected.map(toRevision);

      // Nothing applied: the records Yjs could not read go, and the page
      // has no copy to make.
      if (applied.length === 0) {
        void enqueue(async () => {
          if (generation === removals) {
            const deleted = (await deleteLocalCopies(dropped)) ?? [];

            announceTakenLocalCopies(deleted, listener);
            announceChanged(deleted);
          }
        });

        return;
      }

      cancelCreate();
      read = applied.map(toRevision);
      exists = true;
      report();

      const taken = [...read, ...dropped];
      const target = key;

      void enqueue(async () => {
        if (generation !== removals) {
          return;
        }

        const deleted = await adoptLocalCopies({
          own: getInput(target),
          read: taken,
        });

        settle(deleted !== null);
        announceTakenLocalCopies(deleted ?? [], listener);

        if (deleted !== null) {
          announceChanged([target, ...deleted]);
        }
      });
    },
    keep: (copies): void => {
      if (isStopped || copies.length === 0) {
        return;
      }

      const held = new Set(read.map(({ pageId }) => pageId));

      read = [
        ...read,
        ...copies.filter(({ pageId }) => !held.has(pageId)).map(toRevision),
      ];
      report();
    },
    collect: async (): Promise<LocalCopyCollection> => {
      // A record waiting for its second holds changes too.
      if (createTimer !== null && !isStopped) {
        startCreate();
      }

      await queue;

      const target = key;
      const revisions = new Map(
        read.map(({ pageId, revision }) => [pageId, revision]),
      );
      const stored = await readLocalCopiesOrNull({
        userId: target.userId,
        documentKey: target.documentKey,
      });

      if (stored === null) {
        return { status: "unavailable" };
      }

      const copies = stored.filter(
        ({ pageId, revision }) =>
          pageId === target.pageId || revisions.get(pageId) === revision,
      );

      if (copies.length === 0) {
        // Taken over or gone: nothing to offer, nothing to delete.
        read = [];
        exists = false;
        report();

        return { status: "none" };
      }

      return { status: "found", copies };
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
    setDraft: (next): Promise<void> => {
      if (isStopped) {
        return queue;
      }

      const isChanged =
        draft?.draftKey !== next.draftKey ||
        draft.hasUncertainCreate !== next.hasUncertainCreate ||
        draft.draftClientId !== next.draftClientId ||
        draft.pendingCreate !== next.pendingCreate ||
        draft.place?.spaceId !== next.place?.spaceId ||
        draft.place?.folderId !== next.place?.folderId;

      draft = next;

      if (!exists) {
        startCreate();
      } else if (isChanged) {
        queueFlush();
      }

      return queue;
    },
    moveTo: (documentKey): void => {
      if (isStopped || documentKey === key.documentKey) {
        return;
      }

      const from = key;

      key = { ...key, documentKey };
      listener.key = key;
      draft = undefined;

      // A record waiting for CREATE_DELAY is made under the new key.
      if (!exists) {
        return;
      }

      const generation = removals;

      void enqueue(async () => {
        if (generation !== removals) {
          return;
        }

        // The draft's record is gone (another page took it over, its write
        // failed): the document's is made anew from the whole Y.Doc.
        if (!(await moveLocalCopy({ key: from, documentKey }))) {
          if (generation === removals && exists) {
            startCreate();
          }

          return;
        }

        settle(true);
        announceChanged([{ ...from, documentKey }]);
      });
    },
    remove: (): void => {
      if (isStopped || (!hasCopy() && createTimer === null)) {
        return;
      }

      void forget();
    },
    discard: (records): Promise<void> => {
      isStopped = true;

      return forget(records);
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

// How many documents the user has local copies of: what Sign out warns
// about. Null when the store cannot be read.
const countLocalCopiesOfUser = (userId: string): Promise<null | number> => {
  return countUserLocalCopies(userId);
};

// Sign out (ADR-0014, decision 7): every page of the user, in this tab and
// the others, stops writing and deletes its record; then every record of
// the user goes in one transaction. Records of another user stay. False
// when the store could not be written.
const deleteLocalCopiesOfUser = (userId: string): Promise<boolean> => {
  announceSignedOut(userId);

  return deleteUserLocalCopies(userId);
};

// The ids of the documents the user has local copies of, for the
// Documents screen's "Unsent changes" mark (ADR-0014, decision 9); drafts
// are left out. Null when the store cannot be read.
const readDocumentIdsWithLocalCopies = (
  userId: string,
): Promise<null | Set<string>> => {
  return readDocumentIds(userId);
};

// The user's drafts that wait for the network to be created (`pendingCreate`;
// ADR-0023, decision 9), the newest record of each with its draft id: the
// offline Documents list shows them as "Not created yet". Null when the
// store cannot be read.
const readPendingDrafts = async (
  userId: string,
): Promise<null | Array<{ draftId: string; copy: LocalCopy }>> => {
  const ids = await readPendingDraftIds(userId);

  if (ids === null) {
    return null;
  }

  const found = await Promise.all(
    [...ids].map(async (draftId) => {
      const copies = await readLocalCopiesOrNull({
        userId,
        documentKey: `draft:${draftId}`,
      });
      const copy = (copies ?? [])
        .filter((item) => item.draft?.pendingCreate === true)
        .toSorted((first, second) => second.updatedAt - first.updatedAt)[0];

      return copy === undefined ? [] : [{ draftId, copy }];
    }),
  );

  return found.flat();
};

// Hears, until the returned function is called, that the user's set of
// documents with local copies changed (`onChanged`: read it again) or that
// the user signed out (`onSignedOut`), in this tab or another.
const listenForLocalCopyChanges = (listener: ChangeListener): (() => void) => {
  return listenForChanges(listener);
};

export {
  countLocalCopiesOfUser,
  createLocalCopyWriter,
  deleteLastUser,
  deleteLocalCopiesOfUser,
  listenForLocalCopyChanges,
  readDocumentIdsWithLocalCopies,
  readLastUser,
  readPendingDrafts,
  refreshLastUser,
  writeLastUser,
};
