import { type Doc, encodeStateAsUpdate, mergeUpdates } from "yjs";

// Local copies of a tab's unconfirmed document changes (ADR-0014): one
// IndexedDB database, a record per editor page (tab) of a document, written
// while the room has not acknowledged this tab's changes and deleted once it
// has. IndexedDB directly, behind a thin Promise wrapper; every failure is a
// console.warn and an answer the caller can read (false, an empty list),
// never a throw (decision 8): the editor works as it did without a copy.

const DATABASE_NAME = "driftless-local-copies";
const DATABASE_VERSION = 1;
const COPIES_STORE = "copies";
// Written by Sign out's ticket (offline-resilience/04): the last signed-in
// user, so the error page can name whose copies it deletes.
const META_STORE = "meta";
const USER_INDEX = "userId";
const DOCUMENT_INDEX = "userId_documentKey";
// Past this many updates a record's base and updates are merged into one
// base, in the same transaction.
const MAX_UPDATES = 100;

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
  // made: what the tab saw, with its first unconfirmed change.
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
// or another version taking over (another tab of a newer app).
const openDatabase = (): Promise<IDBDatabase> => {
  const factory = getFactory();

  if (factory === undefined) {
    return Promise.reject(new Error("IndexedDB is not available"));
  }

  if (opened?.factory === factory) {
    return opened.database;
  }

  const database = new Promise<IDBDatabase>((resolve, reject) => {
    const request = factory.open(DATABASE_NAME, DATABASE_VERSION);

    request.onupgradeneeded = (): void => {
      const upgraded = request.result;
      const copies = upgraded.createObjectStore(COPIES_STORE, {
        keyPath: ["userId", "documentKey", "pageId"],
      });

      copies.createIndex(USER_INDEX, "userId");
      copies.createIndex(DOCUMENT_INDEX, ["userId", "documentKey"]);
      upgraded.createObjectStore(META_STORE);
    };
    request.onsuccess = (): void => {
      const result = request.result;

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
      reject(request.error ?? new Error("IndexedDB did not open"));
    };
  });

  opened = { factory, database };
  database.catch(() => {
    forgetDatabase(database);
  });

  return database;
};

type Step = (store: IDBObjectStore) => void;

// Runs `run` in one transaction of the copies store and resolves with what
// `getResult` reads once it has committed. A throw inside a request's
// callback (`step`) aborts the transaction.
const transact = async <Result>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore, step: (callback: Step) => () => void) => void,
  getResult: () => Result,
): Promise<Result> => {
  const database = await openDatabase();

  return new Promise<Result>((resolve, reject) => {
    const transaction = database.transaction(COPIES_STORE, mode);
    const store = transaction.objectStore(COPIES_STORE);
    const step = (callback: Step) => (): void => {
      try {
        callback(store);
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
      run(store, step);
    } catch (error) {
      reject(error);
      transaction.abort();
    }
  });
};

const toKey = ({ userId, documentKey, pageId }: LocalCopyKey): string[] => {
  return [userId, documentKey, pageId];
};

const toRecord = (input: LocalCopyInput): LocalCopy => {
  return {
    userId: input.userId,
    documentKey: input.documentKey,
    pageId: input.pageId,
    base: input.base,
    updates: [],
    knownClientIds: input.knownClientIds,
    revision: getNextRevision(),
    schemaVersion: input.schemaVersion,
    updatedAt: Date.now(),
  };
};

// Read by tag, not instanceof: a structured clone may come back from
// another realm (jsdom's tests, a worker).
const isBytes = (value: unknown): value is Uint8Array => {
  return Object.prototype.toString.call(value) === "[object Uint8Array]";
};

const isLocalCopy = (value: unknown): value is LocalCopy => {
  return (
    typeof value === "object" &&
    value !== null &&
    "revision" in value &&
    typeof value.revision === "number" &&
    "base" in value &&
    isBytes(value.base) &&
    "updates" in value &&
    Array.isArray(value.updates) &&
    value.updates.every(isBytes)
  );
};

// Deletes each record of `read` whose revision is still the one read.
const deleteIfUnchanged = (
  store: IDBObjectStore,
  step: (callback: Step) => () => void,
  read: readonly LocalCopyRevision[],
): void => {
  for (const copy of read) {
    const request = store.get(toKey(copy));

    request.onsuccess = step((current) => {
      const stored: unknown = request.result;

      if (isLocalCopy(stored) && stored.revision === copy.revision) {
        current.delete(toKey(copy));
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
      (store) => {
        store.put(toRecord(input));
      },
      () => true,
    ),
  );
};

// More updates for the page's record, in order (none: only its
// knownClientIds changed). False when there is no such record (another tab
// took it over, or it was never written) or the write failed: the caller
// makes it anew.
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
      (store, step) => {
        const request = store.get(toKey(key));

        request.onsuccess = step((current) => {
          const stored: unknown = request.result;

          if (!isLocalCopy(stored)) {
            return;
          }

          const updates = [...stored.updates, ...added];
          const isMerged = updates.length > MAX_UPDATES;

          isFound = true;
          current.put({
            ...stored,
            base: isMerged
              ? mergeUpdates([stored.base, ...updates])
              : stored.base,
            updates: isMerged ? [] : updates,
            knownClientIds,
            revision: getNextRevision(),
            updatedAt: Date.now(),
          } satisfies LocalCopy);
        });
      },
      () => isFound,
    ),
  );
};

// Every record of the user for the document, of every page; empty when the
// store cannot be read.
const readLocalCopies = ({
  userId,
  documentKey,
}: Pick<LocalCopyKey, "documentKey" | "userId">): Promise<LocalCopy[]> => {
  let copies: LocalCopy[] = [];

  return guard([], () =>
    transact(
      "readonly",
      (store) => {
        const request = store
          .index(DOCUMENT_INDEX)
          .getAll([userId, documentKey]);

        request.onsuccess = (): void => {
          copies = (request.result as unknown[]).filter(isLocalCopy);
        };
      },
      () => copies,
    ),
  );
};

// In one transaction: the page's own record, which holds what it applied
// from `read`, and the deletion of each record of `read` whose revision has
// not changed since. A record a live tab wrote meanwhile stays: its new
// changes are not lost, and what was read goes with this page's sync.
const adoptLocalCopies = ({
  own,
  read,
}: {
  own: LocalCopyInput;
  read: readonly LocalCopyRevision[];
}): Promise<boolean> => {
  return guard(false, () =>
    transact(
      "readwrite",
      (store, step) => {
        store.put(toRecord(own));
        deleteIfUnchanged(
          store,
          step,
          read.filter(({ pageId }) => pageId !== own.pageId),
        );
      },
      () => true,
    ),
  );
};

// Deletes the records read, each only while its revision is the one read.
const deleteLocalCopies = (
  read: readonly LocalCopyRevision[],
): Promise<boolean> => {
  return guard(false, () =>
    transact(
      "readwrite",
      (store, step) => {
        deleteIfUnchanged(store, step, read);
      },
      () => true,
    ),
  );
};

// Deletes the page's own record: only this page writes it.
const deleteLocalCopy = (key: LocalCopyKey): Promise<boolean> => {
  return guard(false, () =>
    transact(
      "readwrite",
      (store) => {
        store.delete(toKey(key));
      },
      () => true,
    ),
  );
};

// What the page shows from its copy: whether a record of it (or one it read
// and has not yet taken over) may be in the store, and whether the last
// write failed (closing the tab asks then).
type LocalCopyState = {
  hasCopy: boolean;
  hasFailed: boolean;
};

type LocalCopyWriter = {
  // Takes over the records read when the page opened, whose changes the
  // page has applied to its Y.Doc: its own record holds them from now on.
  adopt: (read: readonly LocalCopy[]) => void;
  // Writes one update of the Y.Doc (null: the known client ids may have
  // changed): into the page's record, or a new record with the whole Y.Doc
  // when there is none yet or the last write failed.
  save: (update: null | Uint8Array) => void;
  // The room has acknowledged everything: the page's record and those it
  // took over go.
  remove: () => void;
  // The user drops the changes: the same deletions, then nothing more is
  // written. Resolves once they are done.
  discard: () => Promise<void>;
  hasCopy: () => boolean;
};

// The record of one editor page, written in order: every operation waits
// for the one before it.
const createLocalCopyWriter = ({
  key,
  document,
  knownClientIds,
  schemaVersion,
  onStateChange,
}: {
  key: LocalCopyKey;
  document: Doc;
  knownClientIds: Set<number>;
  schemaVersion: string;
  onStateChange: (state: LocalCopyState) => void;
}): LocalCopyWriter => {
  let queue = Promise.resolve();
  // Whether the page's record is in the store, as the operations queued so
  // far leave it.
  let exists = false;
  let isDiscarded = false;
  // Counts remove and discard: a write queued before one of them does not
  // make the record again.
  let removals = 0;
  let writtenClientIds = -1;
  let buffer: Uint8Array[] = [];
  let isFlushQueued = false;
  let read: LocalCopyRevision[] = [];
  let state: LocalCopyState = {
    hasCopy: false,
    hasFailed: !isLocalCopyStorageAvailable(),
  };

  const setState = (patch: Partial<LocalCopyState>): void => {
    const next = { ...state, ...patch };

    if (next.hasCopy !== state.hasCopy || next.hasFailed !== state.hasFailed) {
      state = next;
      onStateChange(state);
    }
  };

  const enqueue = (task: () => Promise<void>): Promise<void> => {
    queue = queue.then(task);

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
    if (!isWritten) {
      exists = false;
    }

    setState({ hasCopy: exists || read.length > 0, hasFailed: !isWritten });
  };

  const create = async (): Promise<void> => {
    settle(await createLocalCopy(getInput()));
  };

  const removeAll = async (): Promise<void> => {
    const taken = read;
    const isDeleted = await deleteLocalCopy(key);

    if (
      taken.length > 0 &&
      (await deleteLocalCopies(taken)) &&
      read === taken
    ) {
      read = [];
    }

    if (isDeleted && !exists) {
      setState({ hasCopy: read.length > 0, hasFailed: false });
    }
  };

  return {
    adopt: (copies): void => {
      if (isDiscarded || copies.length === 0) {
        return;
      }

      read = copies.map(({ userId, documentKey, pageId, revision }) => ({
        userId,
        documentKey,
        pageId,
        revision,
      }));
      exists = true;
      setState({ hasCopy: true });

      const taken = read;

      void enqueue(async () => {
        const isWritten = await adoptLocalCopies({
          own: getInput(),
          read: taken,
        });

        settle(isWritten);
      });
    },
    save: (update): void => {
      if (isDiscarded) {
        return;
      }

      // The new record is the whole Y.Doc, with every update so far.
      if (!exists) {
        exists = true;
        buffer = [];
        void enqueue(create);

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
          exists = true;
          await create();
        }
      });
    },
    remove: (): void => {
      if (!exists && read.length === 0) {
        return;
      }

      exists = false;
      removals += 1;
      void enqueue(removeAll);
    },
    discard: (): Promise<void> => {
      isDiscarded = true;
      exists = false;
      removals += 1;

      return enqueue(removeAll);
    },
    hasCopy: (): boolean => exists || read.length > 0,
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
