import { type Doc, encodeStateAsUpdate, mergeUpdates } from "yjs";

// Local copies of a tab's unconfirmed document changes (ADR-0014 and its
// «Уточнение 2026-10-27»): one IndexedDB database, a record per editor page
// (tab) of a document, written while the room has not acknowledged this
// tab's changes and deleted once it has. IndexedDB directly, behind a thin
// Promise wrapper; every failure is a console.warn and an answer the caller
// can read (false, null, an empty list), never a throw (decision 8): the
// editor works as it did without a copy.
//
// A record is a small head in `copies` (the known client ids, the revision)
// and its Yjs updates, one entry each, in `updates`: the first is the base
// (the whole Y.Doc when the record was made), the rest every later update.
// An append writes one small entry and the head; the base is written once
// and again only when the updates are merged into it.

const DATABASE_NAME = "driftless-local-copies";
const DATABASE_VERSION = 1;
const COPIES_STORE = "copies";
const UPDATES_STORE = "updates";
// Written by Sign out's ticket (offline-resilience/04): the last signed-in
// user, so the error page can name whose copies it deletes.
const META_STORE = "meta";
const USER_INDEX = "userId";
const DOCUMENT_INDEX = "userId_documentKey";
// Past this many updates after the base, the base and the updates are
// merged into one base, in the same transaction.
const MAX_UPDATES = 100;
// How long an unconfirmed change waits for the room's ack before the page
// makes its record: online, the ack usually comes first, and the whole
// Y.Doc is not encoded and written for every change.
const CREATE_DELAY = 1000;
// Other tabs of the app hear on it which records a page has taken over or
// deleted.
const CHANNEL_NAME = "driftless-local-copies";

// The origin of the Y.Doc updates a page applies from local copies: they
// are in the store already and are not written again.
const LOCAL_COPY_ORIGIN = Symbol("local-copy");

type LocalCopyDocumentKey = `document:${string}` | `draft:${string}`;

// A record's key: the signed-in user, the document (or draft) and the page
// that writes it, a random id for the page's life. Two tabs of one document
// write two records and never overwrite each other's.
type LocalCopyKey = {
  userId: string;
  documentKey: LocalCopyDocumentKey;
  pageId: string;
};

type LocalCopy = LocalCopyKey & {
  // Y.encodeStateAsUpdate of the page's whole Y.Doc when the record was
  // made (or when its updates were last merged into it).
  base: Uint8Array;
  // Every Y.Doc update since, the tab's own and the room's, in order.
  updates: Uint8Array[];
  // The client ids the page has seen in the room's state: a room rebuilt
  // from the stored JSON is told apart after a reload too.
  knownClientIds: number[];
  // Grows with every write of the record: a page deletes a record it read
  // only while this is what it read (another live tab may write to it).
  revision: number;
  schemaVersion: string;
  updatedAt: number;
};

// What a conditional delete compares.
type LocalCopyRevision = Pick<LocalCopy, keyof LocalCopyKey | "revision">;

type LocalCopyInput = Omit<LocalCopy, "revision" | "updatedAt" | "updates">;

// The head of a record in COPIES_STORE.
type CopyHead = Omit<LocalCopy, "base" | "updates"> & {
  // The sequence number the next entry of UPDATES_STORE takes, and how
  // many the record has.
  nextSequence: number;
  entries: number;
};

// One entry of UPDATES_STORE.
type CopyEntry = LocalCopyKey & {
  sequence: number;
  update: Uint8Array;
};

let lastRevision = 0;

// Only this tab writes its own pages' records, so a counter of this module
// orders them. It starts from the clock in microseconds, so a record made
// again under the same key never repeats a revision an earlier one had
// (that would take more than 1000 writes a millisecond).
const getNextRevision = (): number => {
  lastRevision = Math.max(Date.now() * 1000, lastRevision + 1);

  return lastRevision;
};

// The kind of the last failure warned about, until a write succeeds: a full
// disk would otherwise warn on every keystroke.
let lastWarning: null | string = null;

const warn = (error: unknown): void => {
  const kind = error instanceof Error ? `${error.name}: ${error.message}` : "";

  if (lastWarning === kind) {
    return;
  }

  lastWarning = kind;
  console.warn("Local copies are unavailable:", error);
};

const getFactory = (): IDBFactory | undefined => {
  return typeof indexedDB === "undefined" ? undefined : indexedDB;
};

const isLocalCopyStorageAvailable = (): boolean => {
  return getFactory() !== undefined;
};

let opened: { factory: IDBFactory; database: Promise<IDBDatabase> } | null =
  null;

const forgetDatabase = (database: Promise<IDBDatabase>): void => {
  if (opened?.database === database) {
    opened = null;
  }
};

// Opened once per factory and kept; opened again after a failure, a close
// or another version taking over (another tab of a newer app). Blocked by
// another tab's older connection, the open fails at once rather than wait:
// a connection that never opens would leave the page without its copy.
const openDatabase = (): Promise<IDBDatabase> => {
  const factory = getFactory();

  if (factory === undefined) {
    return Promise.reject(new Error("IndexedDB is not available"));
  }

  if (opened?.factory === factory) {
    return opened.database;
  }

  const database = new Promise<IDBDatabase>((resolve, reject) => {
    let isSettled = false;
    const request = factory.open(DATABASE_NAME, DATABASE_VERSION);

    request.onupgradeneeded = (): void => {
      const upgraded = request.result;
      const copies = upgraded.createObjectStore(COPIES_STORE, {
        keyPath: ["userId", "documentKey", "pageId"],
      });

      copies.createIndex(USER_INDEX, "userId");
      copies.createIndex(DOCUMENT_INDEX, ["userId", "documentKey"]);
      upgraded.createObjectStore(UPDATES_STORE, {
        keyPath: ["userId", "documentKey", "pageId", "sequence"],
      });
      upgraded.createObjectStore(META_STORE);
    };
    request.onsuccess = (): void => {
      const result = request.result;

      // Opened after the open was given up (blocked): not kept.
      if (isSettled) {
        result.close();

        return;
      }

      isSettled = true;
      result.onversionchange = (): void => {
        result.close();
        forgetDatabase(database);
      };
      result.onclose = (): void => {
        forgetDatabase(database);
      };
      resolve(result);
    };
    request.onerror = (): void => {
      isSettled = true;
      reject(request.error ?? new Error("IndexedDB did not open"));
    };
    request.onblocked = (): void => {
      isSettled = true;
      reject(new Error("IndexedDB open is blocked by another tab"));
    };
  });

  opened = { factory, database };
  database.catch(() => {
    forgetDatabase(database);
  });

  return database;
};

type Stores = { copies: IDBObjectStore; updates: IDBObjectStore };
type Step = (stores: Stores) => void;

// Runs `run` in one transaction of both stores and resolves with what
// `getResult` reads once it has committed. A throw inside a request's
// callback (`step`) aborts the transaction.
const transact = async <Result>(
  mode: IDBTransactionMode,
  run: (stores: Stores, step: (callback: Step) => () => void) => void,
  getResult: () => Result,
): Promise<Result> => {
  const database = await openDatabase();

  return new Promise<Result>((resolve, reject) => {
    const transaction = database.transaction(
      [COPIES_STORE, UPDATES_STORE],
      mode,
    );
    const stores = {
      copies: transaction.objectStore(COPIES_STORE),
      updates: transaction.objectStore(UPDATES_STORE),
    };
    const step = (callback: Step) => (): void => {
      try {
        callback(stores);
      } catch (error) {
        reject(error);
        transaction.abort();
      }
    };

    transaction.oncomplete = (): void => {
      lastWarning = null;
      resolve(getResult());
    };
    transaction.onabort = (): void => {
      reject(transaction.error ?? new Error("IndexedDB transaction aborted"));
    };

    try {
      run(stores, step);
    } catch (error) {
      reject(error);
      transaction.abort();
    }
  });
};

const toKey = ({ userId, documentKey, pageId }: LocalCopyKey): string[] => {
  return [userId, documentKey, pageId];
};

// Every entry of one record: a key array is greater than any number, so
// the upper bound takes every sequence.
const getRecordEntries = (key: LocalCopyKey): IDBKeyRange => {
  return IDBKeyRange.bound(toKey(key), [...toKey(key), []]);
};

const getDocumentEntries = ({
  userId,
  documentKey,
}: Pick<LocalCopyKey, "documentKey" | "userId">): IDBKeyRange => {
  return IDBKeyRange.bound([userId, documentKey], [userId, documentKey, []]);
};

// Read by tag, not instanceof: a structured clone may come back from
// another realm (jsdom's tests, a worker).
const isBytes = (value: unknown): value is Uint8Array => {
  return Object.prototype.toString.call(value) === "[object Uint8Array]";
};

const isHead = (value: unknown): value is CopyHead => {
  return (
    typeof value === "object" &&
    value !== null &&
    "revision" in value &&
    typeof value.revision === "number" &&
    "nextSequence" in value &&
    typeof value.nextSequence === "number" &&
    "entries" in value &&
    typeof value.entries === "number" &&
    "knownClientIds" in value &&
    Array.isArray(value.knownClientIds)
  );
};

const isEntry = (value: unknown): value is CopyEntry => {
  return (
    typeof value === "object" &&
    value !== null &&
    "pageId" in value &&
    typeof value.pageId === "string" &&
    "update" in value &&
    isBytes(value.update)
  );
};

const toEntry = (
  key: LocalCopyKey,
  sequence: number,
  update: Uint8Array,
): CopyEntry => {
  return {
    userId: key.userId,
    documentKey: key.documentKey,
    pageId: key.pageId,
    sequence,
    update,
  };
};

// Puts a record anew: its earlier entries go, the base is entry 0.
const putRecord = (stores: Stores, input: LocalCopyInput): void => {
  stores.updates.delete(getRecordEntries(input));
  stores.copies.put({
    userId: input.userId,
    documentKey: input.documentKey,
    pageId: input.pageId,
    knownClientIds: input.knownClientIds,
    revision: getNextRevision(),
    schemaVersion: input.schemaVersion,
    updatedAt: Date.now(),
    nextSequence: 1,
    entries: 1,
  } satisfies CopyHead);
  stores.updates.put(toEntry(input, 0, input.base));
};

// Deletes each record of `read` whose revision is still the one read, and
// collects the keys it deleted.
const deleteIfUnchanged = (
  stores: Stores,
  step: (callback: Step) => () => void,
  read: readonly LocalCopyRevision[],
  deleted: LocalCopyKey[],
): void => {
  for (const copy of read) {
    const request = stores.copies.get(toKey(copy));

    request.onsuccess = step((current) => {
      const stored: unknown = request.result;

      if (isHead(stored) && stored.revision === copy.revision) {
        current.copies.delete(toKey(copy));
        current.updates.delete(getRecordEntries(copy));
        deleted.push({
          userId: copy.userId,
          documentKey: copy.documentKey,
          pageId: copy.pageId,
        });
      }
    });
  }
};

const guard = async <Result>(
  fallback: Result,
  run: () => Promise<Result>,
): Promise<Result> => {
  try {
    return await run();
  } catch (error) {
    warn(error);

    return fallback;
  }
};

// The page's record, made anew (an earlier one under the key is replaced).
const createLocalCopy = (input: LocalCopyInput): Promise<boolean> => {
  return guard(false, () =>
    transact(
      "readwrite",
      (stores) => {
        putRecord(stores, input);
      },
      () => true,
    ),
  );
};

// More updates for the page's record, in order (none: only its
// knownClientIds changed). Each is an entry of its own; past MAX_UPDATES
// they are merged into the base. False when there is no such record
// (another tab took it over, or it was never written) or the write failed:
// the caller makes it anew.
const appendLocalUpdates = ({
  key,
  updates: added,
  knownClientIds,
}: {
  key: LocalCopyKey;
  updates: readonly Uint8Array[];
  knownClientIds: number[];
}): Promise<boolean> => {
  let isFound = false;

  return guard(false, () =>
    transact(
      "readwrite",
      (stores, step) => {
        const request = stores.copies.get(toKey(key));

        request.onsuccess = step((current) => {
          const stored: unknown = request.result;

          if (!isHead(stored)) {
            return;
          }

          isFound = true;

          const head: CopyHead = {
            ...stored,
            knownClientIds,
            revision: getNextRevision(),
            updatedAt: Date.now(),
          };

          if (stored.entries + added.length <= MAX_UPDATES + 1) {
            added.forEach((update, index) => {
              current.updates.put(
                toEntry(key, stored.nextSequence + index, update),
              );
            });
            current.copies.put({
              ...head,
              nextSequence: stored.nextSequence + added.length,
              entries: stored.entries + added.length,
            } satisfies CopyHead);

            return;
          }

          const entries = current.updates.getAll(getRecordEntries(key));

          entries.onsuccess = step((merging) => {
            const base = mergeUpdates([
              ...(entries.result as unknown[])
                .filter(isEntry)
                .map(({ update }) => update),
              ...added,
            ]);

            merging.updates.delete(getRecordEntries(key));
            merging.updates.put(toEntry(key, stored.nextSequence, base));
            merging.copies.put({
              ...head,
              nextSequence: stored.nextSequence + 1,
              entries: 1,
            } satisfies CopyHead);
          });
        });
      },
      () => isFound,
    ),
  );
};

// Every record of the user for the document, of every page; empty when the
// store cannot be read.
const readLocalCopies = (
  query: Pick<LocalCopyKey, "documentKey" | "userId">,
): Promise<LocalCopy[]> => {
  let heads: unknown[] = [];
  let entries: unknown[] = [];

  return guard([], () =>
    transact(
      "readonly",
      (stores) => {
        const headRequest = stores.copies
          .index(DOCUMENT_INDEX)
          .getAll([query.userId, query.documentKey]);
        const entryRequest = stores.updates.getAll(getDocumentEntries(query));

        headRequest.onsuccess = (): void => {
          heads = headRequest.result as unknown[];
        };
        entryRequest.onsuccess = (): void => {
          entries = entryRequest.result as unknown[];
        };
      },
      () => {
        // Entries come in key order: by page, then by sequence.
        const byPage = new Map<string, Uint8Array[]>();

        for (const entry of entries.filter(isEntry)) {
          byPage.set(entry.pageId, [
            ...(byPage.get(entry.pageId) ?? []),
            entry.update,
          ]);
        }

        return heads.filter(isHead).flatMap((head): LocalCopy[] => {
          const [base, ...updates] = byPage.get(head.pageId) ?? [];

          return base === undefined
            ? []
            : [
                {
                  userId: head.userId,
                  documentKey: head.documentKey,
                  pageId: head.pageId,
                  base,
                  updates,
                  knownClientIds: head.knownClientIds,
                  revision: head.revision,
                  schemaVersion: head.schemaVersion,
                  updatedAt: head.updatedAt,
                },
              ];
        });
      },
    ),
  );
};

// In one transaction: the page's own record, which holds what it applied
// from `read`, and the deletion of each record of `read` whose revision has
// not changed since. A record a live tab wrote meanwhile stays: its new
// changes are not lost, and what was read goes with this page's sync.
// Resolves with the keys deleted, null when the write failed.
const adoptLocalCopies = ({
  own,
  read,
}: {
  own: LocalCopyInput;
  read: readonly LocalCopyRevision[];
}): Promise<LocalCopyKey[] | null> => {
  const deleted: LocalCopyKey[] = [];

  return guard(null, () =>
    transact(
      "readwrite",
      (stores, step) => {
        putRecord(stores, own);
        deleteIfUnchanged(
          stores,
          step,
          read.filter(({ pageId }) => pageId !== own.pageId),
          deleted,
        );
      },
      () => deleted,
    ),
  );
};

// Deletes the records read, each only while its revision is the one read.
// Resolves with the keys deleted, null when the write failed.
const deleteLocalCopies = (
  read: readonly LocalCopyRevision[],
): Promise<LocalCopyKey[] | null> => {
  const deleted: LocalCopyKey[] = [];

  return guard(null, () =>
    transact(
      "readwrite",
      (stores, step) => {
        deleteIfUnchanged(stores, step, read, deleted);
      },
      () => deleted,
    ),
  );
};

// Deletes the page's own record: only this page writes it.
const deleteLocalCopy = (key: LocalCopyKey): Promise<boolean> => {
  return guard(false, () =>
    transact(
      "readwrite",
      (stores) => {
        stores.copies.delete(toKey(key));
        stores.updates.delete(getRecordEntries(key));
      },
      () => true,
    ),
  );
};

// The writers of this tab whose record is in the store, told when another
// page (in this tab or, through the BroadcastChannel, in another) took
// their record over or deleted it.
type TakenListener = { key: LocalCopyKey; onTaken: () => void };

const listeners = new Set<TakenListener>();
let channel: BroadcastChannel | null | undefined;

const isSameKey = (left: LocalCopyKey, right: unknown): boolean => {
  return (
    typeof right === "object" &&
    right !== null &&
    "userId" in right &&
    "documentKey" in right &&
    "pageId" in right &&
    right.userId === left.userId &&
    right.documentKey === left.documentKey &&
    right.pageId === left.pageId
  );
};

const notifyTaken = (keys: unknown, sender: TakenListener | null): void => {
  if (!Array.isArray(keys)) {
    return;
  }

  for (const listener of listeners) {
    if (
      listener !== sender &&
      keys.some((key: unknown) => isSameKey(listener.key, key))
    ) {
      listener.onTaken();
    }
  }
};

const getChannel = (): BroadcastChannel | null => {
  if (channel === undefined) {
    channel =
      typeof BroadcastChannel === "undefined"
        ? null
        : new BroadcastChannel(CHANNEL_NAME);

    if (channel !== null) {
      channel.onmessage = (event: MessageEvent<unknown>): void => {
        const { data } = event;

        if (
          typeof data === "object" &&
          data !== null &&
          "type" in data &&
          data.type === "taken" &&
          "keys" in data
        ) {
          notifyTaken(data.keys, null);
        }
      };
      // Node (the tests) would otherwise keep running for the channel.
      (channel as { unref?: () => void }).unref?.();
    }
  }

  return channel;
};

const announceTaken = (
  keys: readonly LocalCopyKey[],
  sender: TakenListener,
): void => {
  if (keys.length === 0) {
    return;
  }

  notifyTaken(keys, sender);

  try {
    getChannel()?.postMessage({ type: "taken", keys });
  } catch (error) {
    warn(error);
  }
};

// What the page shows from its copy: whether a record of it (or one it read
// and has not yet taken over) may be in the store.
type LocalCopyState = {
  hasCopy: boolean;
};

type LocalCopyWriter = {
  // Takes over the records read when the page opened, whose changes the
  // page has applied to its Y.Doc: its own record holds them from now on.
  adopt: (read: readonly LocalCopy[]) => void;
  // Writes one update of the Y.Doc (null: the known client ids may have
  // changed) into the page's record. Without a record yet, the record is
  // made from the whole Y.Doc CREATE_DELAY later, unless the room
  // acknowledges everything first (remove).
  save: (update: null | Uint8Array) => void;
  // Makes the record now if one is waiting for CREATE_DELAY: the
  // connection dropped, or the page is left.
  createNow: () => void;
  // The room has acknowledged everything: the page's record and those it
  // took over go.
  remove: () => void;
  // The user drops the changes: the same deletions, then nothing more is
  // written. Resolves once they are done.
  discard: () => Promise<void>;
  hasCopy: () => boolean;
  // Every update so far is committed to the store: closing the tab loses
  // nothing.
  isWritten: () => boolean;
  // While attached, the writer hears that another page took its record
  // over, and writes it again (the page's changes are still unconfirmed).
  attach: () => void;
  detach: () => void;
};

// The record of one editor page, written in order: every operation waits
// for the one before it.
const createLocalCopyWriter = ({
  key,
  document,
  knownClientIds,
  schemaVersion,
  onStateChange,
  createDelay = CREATE_DELAY,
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
  let isDiscarded = false;
  let isAttached = false;
  let hasFailed = false;
  // Counts remove and discard: a write queued before one of them does not
  // make the record again.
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
      .catch(warn)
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

  const settle = (isWritten: boolean): void => {
    hasFailed = !isWritten;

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

  const listener: TakenListener = {
    key,
    onTaken: () => {
      // Another page took this record over (it read it while this page was
      // idle) or deleted it: this page's changes are still unconfirmed, so
      // the record is written again.
      if (exists && !isDiscarded) {
        startCreate();
      }
    },
  };

  const removeAll = async (taken: LocalCopyRevision[]): Promise<void> => {
    await deleteLocalCopy(key);

    if (taken.length > 0) {
      announceTaken((await deleteLocalCopies(taken)) ?? [], listener);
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
    adopt: (copies): void => {
      if (isDiscarded || copies.length === 0) {
        return;
      }

      cancelCreate();
      read = copies.map(({ userId, documentKey, pageId, revision }) => ({
        userId,
        documentKey,
        pageId,
        revision,
      }));
      exists = true;
      report();

      const taken = read;
      const generation = removals;

      void enqueue(async () => {
        if (generation !== removals) {
          return;
        }

        const deleted = await adoptLocalCopies({
          own: getInput(),
          read: taken,
        });

        settle(deleted !== null);
        announceTaken(deleted ?? [], listener);
      });
    },
    save: (update): void => {
      if (isDiscarded) {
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

      // Updates that arrive while a write is out go together in the next
      // one, so a slow disk never builds a queue of single updates.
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
    },
    createNow: (): void => {
      if (createTimer !== null && !isDiscarded) {
        startCreate();
      }
    },
    remove: (): void => {
      if (!hasCopy() && createTimer === null) {
        return;
      }

      void forget();
    },
    discard: (): Promise<void> => {
      isDiscarded = true;

      return forget();
    },
    hasCopy,
    isWritten: (): boolean =>
      exists &&
      !hasFailed &&
      createTimer === null &&
      buffer.length === 0 &&
      pending === 0,
    attach: (): void => {
      isAttached = true;
      listeners.add(listener);
    },
    detach: (): void => {
      if (isAttached) {
        isAttached = false;
        listeners.delete(listener);
      }
    },
  };
};

export {
  adoptLocalCopies,
  appendLocalUpdates,
  createLocalCopy,
  createLocalCopyWriter,
  deleteLocalCopies,
  deleteLocalCopy,
  isLocalCopyStorageAvailable,
  LOCAL_COPY_ORIGIN,
  type LocalCopy,
  type LocalCopyDocumentKey,
  type LocalCopyKey,
  type LocalCopyRevision,
  type LocalCopyState,
  type LocalCopyWriter,
  readLocalCopies,
};
