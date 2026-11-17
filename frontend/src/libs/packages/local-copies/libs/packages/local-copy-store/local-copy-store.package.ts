import { mergeUpdates } from "yjs";
import {
  LOCAL_COPY_DOCUMENT_KEY_PREFIX,
  LocalCopyDatabase,
  LocalCopyRule,
} from "../../constants/constants";
import {
  clearLocalCopiesWarning,
  warnLocalCopiesUnavailable,
} from "../../helpers/helpers";
import {
  type LocalCopy,
  type LocalCopyDraft,
  type LocalCopyEntry,
  type LocalCopyHead,
  type LocalCopyInput,
  type LocalCopyKey,
  type LocalCopyRevision,
  type LocalCopyUser,
} from "../../types/types";
import {
  localCopyEntryValidationSchema,
  localCopyHeadValidationSchema,
  localCopyUserValidationSchema,
} from "../../validation-schemas/validation-schemas";

// The IndexedDB layer of the local copies (ADR-0014 and its «Уточнение
// 2026-10-27»): one database, a record per editor page (tab) of a document.
// IndexedDB directly, behind a thin Promise wrapper; every failure is a
// console.warn and an answer the caller can read (false, null, an empty
// list), never a throw (decision 8): the editor works as it did without a
// copy.
//
// A record is a small head in the copies store (the known client ids, the
// revision) and its Yjs updates, one entry each, in the updates store: the
// first is the base (the whole Y.Doc when the record was made), the rest
// every later update. An append writes one small entry and the head; the
// base is written once and again only when the updates are merged into it.
// What is read back is checked against the schemas: a head or an entry off
// their shape is no record.

const {
  COPIES_STORE,
  DOCUMENT_INDEX,
  LAST_USER_KEY,
  META_STORE,
  UPDATES_STORE,
  USER_INDEX,
} = LocalCopyDatabase;

let lastRevision = 0;

// Only this tab writes its own pages' records, so a counter of this module
// orders them. It starts from the clock in microseconds, so a record made
// again under the same key never repeats a revision an earlier one had
// (that would take more than 1000 writes a millisecond).
const DRAFT_KEY_PREFIX = "draft:";

const getNextRevision = (): number => {
  lastRevision = Math.max(Date.now() * 1000, lastRevision + 1);

  return lastRevision;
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
    const request = factory.open(
      LocalCopyDatabase.NAME,
      LocalCopyDatabase.VERSION,
    );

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
      clearLocalCopiesWarning();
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

const readHead = (value: unknown): LocalCopyHead | null => {
  const parsed = localCopyHeadValidationSchema.safeParse(value);

  return parsed.success ? parsed.data : null;
};

const readEntries = (values: unknown[]): LocalCopyEntry[] => {
  return values.flatMap((value) => {
    const parsed = localCopyEntryValidationSchema.safeParse(value);

    return parsed.success ? [parsed.data] : [];
  });
};

const toEntry = (
  key: LocalCopyKey,
  sequence: number,
  update: Uint8Array,
): LocalCopyEntry => {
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
    ...(input.generation === undefined ? {} : { generation: input.generation }),
    updatedAt: Date.now(),
    nextSequence: 1,
    entries: 1,
    ...(input.draft === undefined ? {} : { draft: input.draft }),
  } satisfies LocalCopyHead);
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

      if (
        typeof stored === "object" &&
        stored !== null &&
        "revision" in stored &&
        stored.revision === copy.revision
      ) {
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
    warnLocalCopiesUnavailable(error);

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
// knownClientIds or its draft fields changed). Each is an entry of its own;
// past MAX_UPDATES they are merged into the base. `draft`, when given,
// replaces the draft's fields of the head. False when there is no such
// record (another tab took it over, or it was never written) or the write
// failed: the caller makes it anew.
const appendLocalUpdates = ({
  key,
  updates: added,
  knownClientIds,
  draft,
}: {
  key: LocalCopyKey;
  updates: readonly Uint8Array[];
  knownClientIds: number[];
  draft?: LocalCopyDraft | undefined;
}): Promise<boolean> => {
  let isFound = false;

  return guard(false, () =>
    transact(
      "readwrite",
      (stores, step) => {
        const request = stores.copies.get(toKey(key));

        request.onsuccess = step((current) => {
          const stored = readHead(request.result);

          if (stored === null) {
            return;
          }

          isFound = true;

          const head: LocalCopyHead = {
            ...stored,
            knownClientIds,
            revision: getNextRevision(),
            updatedAt: Date.now(),
            ...(draft === undefined ? {} : { draft }),
          };

          if (stored.entries + added.length <= LocalCopyRule.MAX_UPDATES + 1) {
            added.forEach((update, index) => {
              current.updates.put(
                toEntry(key, stored.nextSequence + index, update),
              );
            });
            current.copies.put({
              ...head,
              nextSequence: stored.nextSequence + added.length,
              entries: stored.entries + added.length,
            } satisfies LocalCopyHead);

            return;
          }

          const entries = current.updates.getAll(getRecordEntries(key));

          entries.onsuccess = step((merging) => {
            const base = mergeUpdates([
              ...readEntries(entries.result).map(({ update }) => update),
              ...added,
            ]);

            merging.updates.delete(getRecordEntries(key));
            merging.updates.put(toEntry(key, stored.nextSequence, base));
            merging.copies.put({
              ...head,
              nextSequence: stored.nextSequence + 1,
              entries: 1,
            } satisfies LocalCopyHead);
          });
        });
      },
      () => isFound,
    ),
  );
};

// Every record of the user for the document, of every page; null when the
// store cannot be read. A head or an entry off the schema is left out.
const readLocalCopiesOrNull = (
  query: Pick<LocalCopyKey, "documentKey" | "userId">,
): Promise<LocalCopy[] | null> => {
  let heads: unknown[] = [];
  let entries: unknown[] = [];

  return guard<LocalCopy[] | null>(null, () =>
    transact(
      "readonly",
      (stores) => {
        const headRequest = stores.copies
          .index(DOCUMENT_INDEX)
          .getAll([query.userId, query.documentKey]);
        const entryRequest = stores.updates.getAll(getDocumentEntries(query));

        headRequest.onsuccess = (): void => {
          heads = headRequest.result;
        };
        entryRequest.onsuccess = (): void => {
          entries = entryRequest.result;
        };
      },
      () => {
        // Entries come in key order: by page, then by sequence.
        const byPage = new Map<string, Uint8Array[]>();

        for (const entry of readEntries(entries)) {
          byPage.set(entry.pageId, [
            ...(byPage.get(entry.pageId) ?? []),
            entry.update,
          ]);
        }

        return heads.flatMap((value): LocalCopy[] => {
          const head = readHead(value);
          const [base, ...updates] =
            head === null ? [] : (byPage.get(head.pageId) ?? []);

          return head === null || base === undefined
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
                  ...(head.generation === undefined
                    ? {}
                    : { generation: head.generation }),
                  updatedAt: head.updatedAt,
                  ...(head.draft === undefined ? {} : { draft: head.draft }),
                },
              ];
        });
      },
    ),
  );
};

// The same, empty when the store cannot be read: a page that applies what
// it finds treats a failed read as no copy.
const readLocalCopies = async (
  query: Pick<LocalCopyKey, "documentKey" | "userId">,
): Promise<LocalCopy[]> => {
  return (await readLocalCopiesOrNull(query)) ?? [];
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

// In one transaction: the page's own record, deleted whatever it holds
// (only this page writes it), and each record of `read` whose revision has
// not changed since. One transaction, so a read in another tab sees either
// every record or none of those deleted, never the own record gone and the
// others still there. Resolves with the keys of `read` deleted, null when
// the write failed.
const discardLocalCopies = ({
  own,
  read,
}: {
  own: LocalCopyKey;
  read: readonly LocalCopyRevision[];
}): Promise<LocalCopyKey[] | null> => {
  const deleted: LocalCopyKey[] = [];

  return guard(null, () =>
    transact(
      "readwrite",
      (stores, step) => {
        stores.copies.delete(toKey(own));
        stores.updates.delete(getRecordEntries(own));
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

// The page's record moved under another document key, in one transaction:
// a new document's draft once POST /documents created it (ADR-0014,
// decision 5), its head without the draft's fields and its updates as they
// are. The page that writes it keeps its page id. False when there is no
// such record or the write failed.
const moveLocalCopy = ({
  key,
  documentKey,
}: {
  key: LocalCopyKey;
  documentKey: LocalCopyKey["documentKey"];
}): Promise<boolean> => {
  const target: LocalCopyKey = { ...key, documentKey };
  let isFound = false;

  return guard(false, () =>
    transact(
      "readwrite",
      (stores, step) => {
        const headRequest = stores.copies.get(toKey(key));
        const entryRequest = stores.updates.getAll(getRecordEntries(key));

        // Requests of one transaction succeed in order: the head is read.
        entryRequest.onsuccess = step((current) => {
          const stored = readHead(headRequest.result);

          if (stored === null) {
            return;
          }

          isFound = true;

          current.copies.delete(toKey(key));
          current.updates.delete(getRecordEntries(key));
          current.updates.delete(getRecordEntries(target));
          // A document's head: the draft's fields stay behind.
          current.copies.put({
            userId: stored.userId,
            documentKey,
            pageId: stored.pageId,
            knownClientIds: stored.knownClientIds,
            revision: getNextRevision(),
            schemaVersion: stored.schemaVersion,
            ...(stored.generation === undefined
              ? {}
              : { generation: stored.generation }),
            updatedAt: Date.now(),
            nextSequence: stored.nextSequence,
            entries: stored.entries,
          } satisfies LocalCopyHead);

          for (const { sequence, update } of readEntries(entryRequest.result)) {
            current.updates.put(toEntry(target, sequence, update));
          }
        });
      },
      () => isFound,
    ),
  );
};

// A transaction of the stores named, for what the copies' own transact
// does not cover: the meta store. Resolves with what `getResult` reads once
// it has committed.
const transactStores = async <Result>(
  storeNames: readonly string[],
  mode: IDBTransactionMode,
  run: (transaction: IDBTransaction) => void,
  getResult: () => Result,
): Promise<Result> => {
  const database = await openDatabase();

  return new Promise<Result>((resolve, reject) => {
    const transaction = database.transaction([...storeNames], mode);

    transaction.oncomplete = (): void => {
      clearLocalCopiesWarning();
      resolve(getResult());
    };
    transaction.onabort = (): void => {
      reject(transaction.error ?? new Error("IndexedDB transaction aborted"));
    };

    try {
      run(transaction);
    } catch (error) {
      reject(error);
      transaction.abort();
    }
  });
};

// Every key of one user in the copies and the updates store: both keys
// start with the user id, and a key array is greater than any string.
const getUserRecords = (userId: string): IDBKeyRange => {
  return IDBKeyRange.bound([userId], [userId, []]);
};

// Deletes `meta.lastUser` within the transaction when it names this user
// (whatever else it holds: an entry off the schema still names its user).
const deleteLastUserIn = (meta: IDBObjectStore, userId: string): void => {
  const lastUser = meta.get(LAST_USER_KEY);

  lastUser.onsuccess = (): void => {
    const stored: unknown = lastUser.result;

    if (
      typeof stored === "object" &&
      stored !== null &&
      "userId" in stored &&
      stored.userId === userId
    ) {
      meta.delete(LAST_USER_KEY);
    }
  };
};

// How many documents (and drafts) the user has records of, whatever page
// wrote them; null when the store cannot be read. A head off the schema
// is no record.
const countUserLocalCopies = (userId: string): Promise<null | number> => {
  let heads: unknown[] = [];

  return guard<null | number>(null, () =>
    transactStores(
      [COPIES_STORE],
      "readonly",
      (transaction) => {
        const request = transaction
          .objectStore(COPIES_STORE)
          .index(USER_INDEX)
          .getAll(userId);

        request.onsuccess = (): void => {
          heads = request.result;
        };
      },
      () =>
        new Set(
          heads.flatMap((value) => {
            const head = readHead(value);

            return head === null ? [] : [head.documentKey];
          }),
        ).size,
    ),
  );
};

// The ids of the documents the user has records of, whatever page wrote
// them: the Documents screen's "Unsent changes" mark (ADR-0014, decision
// 9). A draft (`draft:<id>`) has no row there and is left out; a head off
// the schema is no record. Null when the store cannot be read.
const readDocumentIdsWithLocalCopies = (
  userId: string,
): Promise<null | Set<string>> => {
  let heads: unknown[] = [];

  return guard<null | Set<string>>(null, () =>
    transactStores(
      [COPIES_STORE],
      "readonly",
      (transaction) => {
        const request = transaction
          .objectStore(COPIES_STORE)
          .index(USER_INDEX)
          .getAll(userId);

        request.onsuccess = (): void => {
          heads = request.result;
        };
      },
      () =>
        new Set(
          heads.flatMap((value) => {
            const head = readHead(value);

            return head?.userId === userId &&
              head.documentKey.startsWith(LOCAL_COPY_DOCUMENT_KEY_PREFIX)
              ? [head.documentKey.slice(LOCAL_COPY_DOCUMENT_KEY_PREFIX.length)]
              : [];
          }),
        ),
    ),
  );
};

// The ids of the user's drafts whose record says `pendingCreate` (ADR-0023,
// decision 9): `draft:<id>` heads only. Null when the store cannot be read.
const readPendingDraftIds = (userId: string): Promise<null | Set<string>> => {
  let heads: unknown[] = [];

  return guard<null | Set<string>>(null, () =>
    transactStores(
      [COPIES_STORE],
      "readonly",
      (transaction) => {
        const request = transaction
          .objectStore(COPIES_STORE)
          .index(USER_INDEX)
          .getAll(userId);

        request.onsuccess = (): void => {
          heads = request.result;
        };
      },
      () =>
        new Set(
          heads.flatMap((value) => {
            const head = readHead(value);

            return head?.userId === userId &&
              head.documentKey.startsWith(DRAFT_KEY_PREFIX) &&
              head.draft?.pendingCreate === true
              ? [head.documentKey.slice(DRAFT_KEY_PREFIX.length)]
              : [];
          }),
        ),
    ),
  );
};

// Sign out (ADR-0014, decision 7), in one transaction: every head and
// update of the user, whatever page wrote them, and the last signed-in user
// while it names this one. Another user's records stay. False when the
// write failed.
const deleteUserLocalCopies = (userId: string): Promise<boolean> => {
  return guard(false, () =>
    transactStores(
      [COPIES_STORE, UPDATES_STORE, META_STORE],
      "readwrite",
      (transaction) => {
        transaction.objectStore(COPIES_STORE).delete(getUserRecords(userId));
        transaction.objectStore(UPDATES_STORE).delete(getUserRecords(userId));
        deleteLastUserIn(transaction.objectStore(META_STORE), userId);
      },
      () => true,
    ),
  );
};

// Sign out's own deletion of `meta.lastUser`, apart from the records' (which
// also deletes it): a failed records' delete still leaves no email of the
// user who signed out behind. Only an entry naming this user goes; true
// when none is left (deleted, or another user's or no entry), false when
// the store could not be written.
const deleteLastUser = (userId: string): Promise<boolean> => {
  return guard(false, () =>
    transactStores(
      [META_STORE],
      "readwrite",
      (transaction) => {
        deleteLastUserIn(transaction.objectStore(META_STORE), userId);
      },
      () => true,
    ),
  );
};

// The last signed-in user, `user: null` when there is none or it is off the
// schema; null when the store cannot be read (Sign out on the error page
// then says it deleted nothing).
const readLastUser = (): Promise<{ user: LocalCopyUser | null } | null> => {
  let stored: unknown;

  return guard<{ user: LocalCopyUser | null } | null>(null, () =>
    transactStores(
      [META_STORE],
      "readonly",
      (transaction) => {
        const request = transaction.objectStore(META_STORE).get(LAST_USER_KEY);

        request.onsuccess = (): void => {
          stored = request.result;
        };
      },
      () => {
        const parsed = localCopyUserValidationSchema.safeParse(stored);

        return { user: parsed.success ? parsed.data : null };
      },
    ),
  );
};

// Sign-in and sign-up write the user who signed in, over any earlier one.
const writeLastUser = (user: LocalCopyUser): Promise<boolean> => {
  return guard(false, () =>
    transactStores(
      [META_STORE],
      "readwrite",
      (transaction) => {
        transaction
          .objectStore(META_STORE)
          .put(
            { userId: user.userId, email: user.email } satisfies LocalCopyUser,
            LAST_USER_KEY,
          );
      },
      () => true,
    ),
  );
};

// A page drawn for a signed-in user refreshes the entry only while it is
// empty (or off the schema) or names the same user, in one transaction: a
// page drawn for an earlier user (Back, a tab left open while someone else
// signed in) never replaces whoever signed in last. False when it wrote
// nothing or the store could not be written.
const refreshLastUser = (user: LocalCopyUser): Promise<boolean> => {
  let isWritten = false;

  return guard(false, () =>
    transactStores(
      [META_STORE],
      "readwrite",
      (transaction) => {
        const meta = transaction.objectStore(META_STORE);
        const request = meta.get(LAST_USER_KEY);

        request.onsuccess = (): void => {
          const stored = localCopyUserValidationSchema.safeParse(
            request.result,
          );

          if (stored.success && stored.data.userId !== user.userId) {
            return;
          }

          meta.put(
            { userId: user.userId, email: user.email } satisfies LocalCopyUser,
            LAST_USER_KEY,
          );
          isWritten = true;
        };
      },
      () => isWritten,
    ),
  );
};

export {
  adoptLocalCopies,
  appendLocalUpdates,
  countUserLocalCopies,
  createLocalCopy,
  deleteLastUser,
  deleteLocalCopies,
  deleteUserLocalCopies,
  discardLocalCopies,
  isLocalCopyStorageAvailable,
  moveLocalCopy,
  readDocumentIdsWithLocalCopies,
  readLastUser,
  readLocalCopies,
  readLocalCopiesOrNull,
  readPendingDraftIds,
  refreshLastUser,
  writeLastUser,
};
