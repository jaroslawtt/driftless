import { OfflineDatabase } from "../../constants/constants";
import {
  clearOfflineSnapshotsWarning,
  warnOfflineSnapshotsUnavailable,
} from "../../helpers/helpers";
import {
  type OfflineSnapshot,
  type OfflineSnapshotHead,
  type OfflineSnapshotInput,
  type OfflineSnapshotWriteResult,
} from "../../types/types";
import {
  offlineSessionMarkerValidationSchema,
  offlineSnapshotHeadValidationSchema,
  offlineSnapshotStateValidationSchema,
} from "../../validation-schemas/validation-schemas";

// The IndexedDB layer of the offline snapshots (ADR-0023, decision 2): one
// database, a head and a state per document of a user. IndexedDB directly,
// behind a thin Promise wrapper; every failure is a console.warn and an
// answer the caller can read (false, null, an empty list), never a throw. It
// never goes to the network.

const {
  HEADS_STORE,
  META_STORE,
  OFFLINE_FLAG_PREFIX,
  PERSIST_FLAG_PREFIX,
  SESSION_MARKER_KEY,
  STATES_STORE,
  USER_INDEX,
} = OfflineDatabase;

type SessionMarker = {
  userId: string;
  expiresAt: number;
  highWaterAt: number;
};

const getFactory = (): IDBFactory | undefined => {
  return typeof indexedDB === "undefined" ? undefined : indexedDB;
};

const isOfflineStorageAvailable = (): boolean => {
  return getFactory() !== undefined;
};

let opened: { factory: IDBFactory; database: Promise<IDBDatabase> } | null =
  null;

const forgetDatabase = (database: Promise<IDBDatabase>): void => {
  if (opened?.database === database) {
    opened = null;
  }
};

// Opened once per factory and kept; opened again after a failure, a close or
// another version taking over. Blocked by another tab's older connection,
// the open fails at once rather than wait.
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
    const request = factory.open(OfflineDatabase.NAME, OfflineDatabase.VERSION);

    request.onupgradeneeded = (): void => {
      const upgraded = request.result;
      const heads = upgraded.createObjectStore(HEADS_STORE, {
        keyPath: ["userId", "documentId"],
      });

      heads.createIndex(USER_INDEX, "userId");
      upgraded.createObjectStore(STATES_STORE, {
        keyPath: ["userId", "documentId"],
      });
      upgraded.createObjectStore(META_STORE);
    };
    request.onsuccess = (): void => {
      const result = request.result;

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

const toPromise = <Result>(request: IDBRequest<Result>): Promise<Result> => {
  return new Promise<Result>((resolve, reject) => {
    request.onsuccess = (): void => {
      resolve(request.result);
    };
    request.onerror = (): void => {
      reject(request.error ?? new Error("IndexedDB request failed"));
    };
  });
};

type Stores = {
  heads: IDBObjectStore;
  meta: IDBObjectStore;
  states: IDBObjectStore;
};

// Runs `run` in one transaction over all three stores; `run` awaits only
// requests of this transaction, so it stays open. Resolves with `run`'s
// answer once the transaction committed, rejects when it aborted.
const transact = async <Result>(
  mode: IDBTransactionMode,
  run: (stores: Stores, abort: () => void) => Promise<Result>,
): Promise<Result> => {
  const database = await openDatabase();

  return new Promise<Result>((resolve, reject) => {
    const transaction = database.transaction(
      [HEADS_STORE, STATES_STORE, META_STORE],
      mode,
    );
    let result: Result;
    let hasResult = false;

    transaction.oncomplete = (): void => {
      clearOfflineSnapshotsWarning();

      if (hasResult) {
        resolve(result);
      } else {
        reject(new Error("IndexedDB transaction gave no result"));
      }
    };
    transaction.onabort = (): void => {
      reject(
        transaction.error ??
          new DOMException("IndexedDB transaction aborted", "AbortError"),
      );
    };

    run(
      {
        heads: transaction.objectStore(HEADS_STORE),
        meta: transaction.objectStore(META_STORE),
        states: transaction.objectStore(STATES_STORE),
      },
      () => {
        transaction.abort();
      },
    ).then(
      (value) => {
        result = value;
        hasResult = true;
      },
      (error: unknown) => {
        reject(error);

        try {
          transaction.abort();
        } catch {
          // Already finished.
        }
      },
    );
  });
};

const attempt = async <Result>(
  fallback: Result,
  action: () => Promise<Result>,
): Promise<Result> => {
  try {
    return await action();
  } catch (error) {
    warnOfflineSnapshotsUnavailable(error);

    return fallback;
  }
};

const parseHeads = (rows: unknown[]): OfflineSnapshotHead[] => {
  const heads: OfflineSnapshotHead[] = [];

  for (const row of rows) {
    const parsed = offlineSnapshotHeadValidationSchema.safeParse(row);

    if (parsed.success) {
      heads.push(parsed.data);
    }
  }

  return heads;
};

type WriteOptions = {
  now: number;
  // The most the user's snapshots may add up to (bytes), decided by the
  // caller from the quota.
  budget: number;
  // Documents eviction must leave alone: unsent changes in local-copies.
  protectedIds: ReadonlySet<string>;
};

const isOfflineEnabledIn = async (
  meta: IDBObjectStore,
  userId: string,
): Promise<boolean> => {
  // No entry means on (the owner's decision of 2026-11-08).
  return (
    (await toPromise(meta.get(`${OFFLINE_FLAG_PREFIX}${userId}`))) !== false
  );
};

const deleteUserIn = async (
  { heads, states }: Stores,
  userId: string,
): Promise<void> => {
  const keys = await toPromise(
    heads.index(USER_INDEX).getAllKeys(IDBKeyRange.only(userId)),
  );
  const range = IDBKeyRange.bound([userId], [userId, []]);

  // Delete heads by their own keys and states by range: a broken head is
  // gone too.
  for (const key of keys) {
    heads.delete(key);
  }

  states.delete(range);
};

// One transaction: the switch is on, the snapshot is put, and the oldest
// unprotected ones are evicted until the sum of `bytes` fits the budget
// (ADR-0023, decision 2). If it still does not fit the transaction aborts:
// nothing is evicted for a snapshot that is not written.
const writeOfflineSnapshot = async (
  input: OfflineSnapshotInput,
  { now, budget, protectedIds }: WriteOptions,
): Promise<OfflineSnapshotWriteResult> => {
  const { isOpening, state, ...fields } = input;
  const bytes = state.byteLength;

  try {
    return await transact("readwrite", async (stores, abort) => {
      if (!(await isOfflineEnabledIn(stores.meta, input.userId))) {
        return "disabled";
      }

      const own = parseHeads(
        await toPromise(
          stores.heads.index(USER_INDEX).getAll(IDBKeyRange.only(input.userId)),
        ),
      );
      const others = own.filter(
        ({ documentId }) => documentId !== input.documentId,
      );
      const previous = own.find(
        ({ documentId }) => documentId === input.documentId,
      );
      let total = bytes + others.reduce((sum, head) => sum + head.bytes, 0);

      if (total > budget) {
        const evictable = others
          .filter(({ documentId }) => !protectedIds.has(documentId))
          .sort((first, second) => first.lastOpenedAt - second.lastOpenedAt);

        for (const head of evictable) {
          if (total <= budget) {
            break;
          }

          stores.heads.delete([head.userId, head.documentId]);
          stores.states.delete([head.userId, head.documentId]);
          total -= head.bytes;
        }
      }

      if (total > budget) {
        abort();

        return "no-room";
      }

      const head: OfflineSnapshotHead = {
        ...fields,
        knownClientIds: [...fields.knownClientIds],
        bytes,
        lastOpenedAt: isOpening ? now : (previous?.lastOpenedAt ?? now),
        savedAt: now,
      };

      stores.heads.put(head);
      stores.states.put({
        userId: input.userId,
        documentId: input.documentId,
        state,
      });

      return "written";
    });
  } catch (error) {
    // The abort for "no-room" lands here as a rejection of the transaction.
    if (error instanceof DOMException && error.name === "AbortError") {
      return "no-room";
    }

    warnOfflineSnapshotsUnavailable(error);

    return "failed";
  }
};

const readOfflineSnapshotHeads = async (
  userId: string,
): Promise<null | OfflineSnapshotHead[]> => {
  return await attempt<null | OfflineSnapshotHead[]>(null, async () => {
    return await transact("readonly", async ({ heads }) => {
      return parseHeads(
        await toPromise(
          heads.index(USER_INDEX).getAll(IDBKeyRange.only(userId)),
        ),
      );
    });
  });
};

// null: the store failed. `{ head: null }`: no snapshot, or one off the
// schemas (a broken record is no snapshot).
const readOfflineSnapshotRecord = async (
  userId: string,
  documentId: string,
): Promise<null | {
  head: null | OfflineSnapshotHead;
  snapshot: null | OfflineSnapshot;
}> => {
  return await attempt<null | {
    head: null | OfflineSnapshotHead;
    snapshot: null | OfflineSnapshot;
  }>(null, async () => {
    return await transact("readonly", async ({ heads, states }) => {
      const [rawHead, rawState] = await Promise.all([
        toPromise(heads.get([userId, documentId])),
        toPromise(states.get([userId, documentId])),
      ]);
      const head = offlineSnapshotHeadValidationSchema.safeParse(rawHead);
      const state = offlineSnapshotStateValidationSchema.safeParse(rawState);

      if (!head.success) {
        return { head: null, snapshot: null };
      }

      return {
        head: head.data,
        snapshot: state.success
          ? { head: head.data, state: state.data.state }
          : null,
      };
    });
  });
};

const deleteOfflineSnapshot = async (
  userId: string,
  documentId: string,
): Promise<boolean> => {
  return await attempt(false, async () => {
    return await transact("readwrite", ({ heads, states }) => {
      heads.delete([userId, documentId]);
      states.delete([userId, documentId]);

      return Promise.resolve(true);
    });
  });
};

const deleteOfflineSnapshotsOfUser = async (
  userId: string,
): Promise<boolean> => {
  return await attempt(false, async () => {
    return await transact("readwrite", async (stores) => {
      await deleteUserIn(stores, userId);

      return true;
    });
  });
};

const readOfflineEnabled = async (userId: string): Promise<boolean> => {
  return await attempt(true, async () => {
    return await transact("readonly", async ({ meta }) => {
      return await isOfflineEnabledIn(meta, userId);
    });
  });
};

// Turning it off erases the user's snapshots in the same transaction
// (ADR-0023, decision 3); the local copies are another database and stay.
const writeOfflineEnabled = async (
  userId: string,
  isEnabled: boolean,
): Promise<boolean> => {
  return await attempt(false, async () => {
    return await transact("readwrite", async (stores) => {
      stores.meta.put(isEnabled, `${OFFLINE_FLAG_PREFIX}${userId}`);

      if (!isEnabled) {
        await deleteUserIn(stores, userId);
      }

      return true;
    });
  });
};

const readPersistAsked = async (userId: string): Promise<boolean> => {
  return await attempt(true, async () => {
    return await transact("readonly", async ({ meta }) => {
      return (
        (await toPromise(meta.get(`${PERSIST_FLAG_PREFIX}${userId}`))) === true
      );
    });
  });
};

const writePersistAsked = async (userId: string): Promise<boolean> => {
  return await attempt(false, async () => {
    return await transact("readwrite", ({ meta }) => {
      meta.put(true, `${PERSIST_FLAG_PREFIX}${userId}`);

      return Promise.resolve(true);
    });
  });
};

// undefined: the store failed; null: no marker (or one off the schema).
const readSessionMarker = async (): Promise<
  null | SessionMarker | undefined
> => {
  return await attempt<null | SessionMarker | undefined>(
    undefined,
    async () => {
      return await transact("readonly", async ({ meta }) => {
        const parsed = offlineSessionMarkerValidationSchema.safeParse(
          await toPromise(meta.get(SESSION_MARKER_KEY)),
        );

        return parsed.success ? parsed.data : null;
      });
    },
  );
};

// One marker per browser: recording another user's replaces it, and the
// earlier user's snapshots go in the same transaction (they would be left
// with no marker that could ever read them, ADR-0023, decision 5).
const writeSessionMarker = async (marker: SessionMarker): Promise<boolean> => {
  return await attempt(false, async () => {
    return await transact("readwrite", async (stores) => {
      const previous: unknown = await toPromise(
        stores.meta.get(SESSION_MARKER_KEY),
      );
      const previousUserId =
        typeof previous === "object" &&
        previous !== null &&
        "userId" in previous &&
        typeof previous.userId === "string"
          ? previous.userId
          : null;

      if (previousUserId !== null && previousUserId !== marker.userId) {
        await deleteUserIn(stores, previousUserId);
        deleteUserFlags(stores.meta, previousUserId);
      }

      stores.meta.put(marker, SESSION_MARKER_KEY);

      return true;
    });
  });
};

const deleteUserFlags = (meta: IDBObjectStore, userId: string): void => {
  meta.delete(`${OFFLINE_FLAG_PREFIX}${userId}`);
  meta.delete(`${PERSIST_FLAG_PREFIX}${userId}`);
};

// The marker and the snapshots of its user, in one transaction: an expired
// session leaves neither. Sign out (`isSignOut`) also takes the user's
// switch and persistence flags: nothing of the user stays in the database.
const eraseSession = async (
  userId: null | string,
  { isSignOut = false }: { isSignOut?: boolean } = {},
): Promise<boolean> => {
  return await attempt(false, async () => {
    return await transact("readwrite", async (stores) => {
      stores.meta.delete(SESSION_MARKER_KEY);

      if (userId !== null) {
        await deleteUserIn(stores, userId);

        if (isSignOut) {
          deleteUserFlags(stores.meta, userId);
        }
      }

      return true;
    });
  });
};

export {
  deleteOfflineSnapshot,
  deleteOfflineSnapshotsOfUser,
  eraseSession,
  isOfflineStorageAvailable,
  readOfflineEnabled,
  readOfflineSnapshotHeads,
  readOfflineSnapshotRecord,
  readPersistAsked,
  readSessionMarker,
  type SessionMarker,
  writeOfflineEnabled,
  writeOfflineSnapshot,
  writePersistAsked,
  writeSessionMarker,
};
