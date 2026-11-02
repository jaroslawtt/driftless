"use client";

import {
  createContext,
  type FC,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
} from "react";
import { LOCAL_CHANGES_READ_TIMEOUT } from "../../constants/constants";
import { settleWithin } from "~/libs/helpers/helpers";
import {
  isLocalCopyStorageAvailable,
  listenForLocalCopyChanges,
  readDocumentIdsWithLocalCopies,
} from "~/libs/packages/local-copies/local-copies";

type LocalChangesStore = {
  subscribe: (listener: () => void) => () => void;
  has: (documentId: string) => boolean;
  // Reads the store now and on every change, until the returned function
  // is called.
  start: () => () => void;
};

const NO_IDS: ReadonlySet<string> = new Set();

const isSameSet = (
  left: ReadonlySet<string>,
  right: ReadonlySet<string>,
): boolean => {
  return left.size === right.size && [...left].every((id) => right.has(id));
};

// The user's documents with local copies in this browser, read from
// IndexedDB: at the start, when the tab is shown again and when the
// records change (ADR-0014, decision 9). One read at a time: a change
// heard while one is out reads once more after it, however many came. A
// read that takes longer than LOCAL_CHANGES_READ_TIMEOUT counts as failed
// and the next one does not wait for it; a failed read keeps what the last
// one found. Sign out of the user, here or in another tab, drops every
// mark at once (its deletion follows the message) and what a read already
// out brings.
const createLocalChangesStore = (userId: string): LocalChangesStore => {
  let ids = NO_IDS;
  const listeners = new Set<() => void>();
  // Raised by a sign-out and a stop: a read out before brings nothing.
  let generation = 0;
  let isReading = false;
  let isReadAgain = false;
  let isStarted = false;

  const setIds = (next: ReadonlySet<string>): void => {
    if (isSameSet(ids, next)) {
      return;
    }

    ids = next;
    for (const listener of listeners) {
      listener();
    }
  };

  const read = (): void => {
    if (!isStarted) {
      return;
    }

    if (isReading) {
      isReadAgain = true;

      return;
    }

    isReading = true;

    const current = generation;

    void settleWithin(
      readDocumentIdsWithLocalCopies(userId),
      LOCAL_CHANGES_READ_TIMEOUT,
    ).then((next) => {
      isReading = false;

      if (next !== null && current === generation) {
        setIds(next);
      }

      if (isReadAgain) {
        isReadAgain = false;
        read();
      }
    });
  };

  return {
    subscribe: (listener) => {
      listeners.add(listener);

      return (): void => {
        listeners.delete(listener);
      };
    },
    has: (documentId) => ids.has(documentId),
    start: () => {
      if (!isLocalCopyStorageAvailable()) {
        return (): void => undefined;
      }

      isStarted = true;

      const onVisibilityChange = (): void => {
        if (document.visibilityState === "visible") {
          read();
        }
      };
      const stopListening = listenForLocalCopyChanges({
        userId,
        onChanged: read,
        onSignedOut: () => {
          generation += 1;
          isReadAgain = false;
          setIds(NO_IDS);
        },
      });

      document.addEventListener("visibilitychange", onVisibilityChange);
      read();

      return (): void => {
        isStarted = false;
        generation += 1;
        isReadAgain = false;
        stopListening();
        document.removeEventListener("visibilitychange", onVisibilityChange);
      };
    },
  };
};

const LocalChangesContext = createContext<LocalChangesStore | null>(null);

type Properties = {
  // The signed-in user, from the page: only their records mark a row.
  userId: string;
  children: ReactNode;
};

// Which of the user's documents have changes in this browser that have not
// reached the server (ADR-0014, decision 9; ticket offline-resilience/05),
// for the rows' "Unsent changes" badge. The server knows nothing of local
// copies: the server and hydration draw no mark, and the browser reads
// IndexedDB once the page has mounted. Without IndexedDB, or while it does
// not answer, no row is marked and the list works as before.
const LocalChangesProvider: FC<Properties> = ({ userId, children }) => {
  const store = useMemo(() => createLocalChangesStore(userId), [userId]);

  useEffect(() => store.start(), [store]);

  return (
    <LocalChangesContext.Provider value={store}>
      {children}
    </LocalChangesContext.Provider>
  );
};

const subscribeToNothing = (): (() => void) => {
  return (): void => undefined;
};

// Whether the document has local changes of the user in this browser:
// false on the server, at hydration and outside the provider. A row reads
// only its own answer, so a change re-renders only the rows it touches.
const useHasLocalChanges = (documentId: string): boolean => {
  const store = useContext(LocalChangesContext);

  return useSyncExternalStore(
    store?.subscribe ?? subscribeToNothing,
    () => store?.has(documentId) ?? false,
    () => false,
  );
};

export { LocalChangesProvider, useHasLocalChanges };
