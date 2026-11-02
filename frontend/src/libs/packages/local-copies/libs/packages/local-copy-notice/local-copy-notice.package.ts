import { LocalCopyDatabase } from "../../constants/constants";
import { warnLocalCopiesUnavailable } from "../../helpers/helpers";
import { type LocalCopyKey } from "../../types/types";

// Tells the writers whose record another page took over or deleted
// (ADR-0014, «Уточнение 2026-10-27»): the writers of this tab directly, and
// those of the app's other tabs through a BroadcastChannel. A writer whose
// page still has unconfirmed changes writes its record again. And that the
// user signed out (ADR-0014, decision 7): every writer of that user stops
// and deletes its record.
//
// And, for the Documents screen's "Unsent changes" mark (ADR-0014,
// decision 9; ticket offline-resilience/05), that a user's set of document
// records changed: a record was made, deleted, taken over or moved under a
// document's id. Not every appended update: the set of documents with a
// record stays as it was, and the screen would read the store for nothing.
type TakenListener = {
  key: LocalCopyKey;
  onTaken: () => void;
  onSignedOut: () => void;
};

type ChangeListener = {
  userId: string;
  onChanged: () => void;
  onSignedOut: () => void;
};

const listeners = new Set<TakenListener>();
const changeListeners = new Set<ChangeListener>();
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

const notifySignedOut = (userId: unknown): void => {
  if (typeof userId !== "string") {
    return;
  }

  for (const listener of listeners) {
    if (listener.key.userId === userId) {
      listener.onSignedOut();
    }
  }

  for (const listener of changeListeners) {
    if (listener.userId === userId) {
      listener.onSignedOut();
    }
  }
};

const notifyChanged = (userId: unknown): void => {
  if (typeof userId !== "string") {
    return;
  }

  for (const listener of changeListeners) {
    if (listener.userId === userId) {
      listener.onChanged();
    }
  }
};

const getChannel = (): BroadcastChannel | null => {
  if (channel === undefined) {
    channel =
      typeof BroadcastChannel === "undefined"
        ? null
        : new BroadcastChannel(LocalCopyDatabase.CHANNEL_NAME);

    if (channel !== null) {
      channel.onmessage = (event: MessageEvent<unknown>): void => {
        const { data } = event;

        if (typeof data !== "object" || data === null || !("type" in data)) {
          return;
        }

        if (data.type === "taken" && "keys" in data) {
          notifyTaken(data.keys, null);
        } else if (data.type === "signed-out" && "userId" in data) {
          notifySignedOut(data.userId);
        } else if (data.type === "changed" && "userId" in data) {
          notifyChanged(data.userId);
        }
      };
      // Node (the tests) would otherwise keep running for the channel.
      (channel as { unref?: () => void }).unref?.();
    }
  }

  return channel;
};

// Hears, until the returned function is called, that another page took the
// listener's record over or deleted it. Opens the channel, so a message of
// another tab reaches this one.
const listenForTakenLocalCopy = (listener: TakenListener): (() => void) => {
  listeners.add(listener);
  getChannel();

  return (): void => {
    listeners.delete(listener);
  };
};

// The records `sender` took over or deleted: every other listener of them,
// here and in the other tabs, hears it.
const announceTakenLocalCopies = (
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
    warnLocalCopiesUnavailable(error);
  }
};

// The user signs out in this tab: the writers of their records stop and
// delete them, here and in the other tabs.
const announceSignedOut = (userId: string): void => {
  notifySignedOut(userId);

  try {
    getChannel()?.postMessage({ type: "signed-out", userId });
  } catch (error) {
    warnLocalCopiesUnavailable(error);
  }
};

// Hears, until the returned function is called, that the user's records
// changed or that the user signed out, in this tab or another.
const listenForLocalCopyChanges = (listener: ChangeListener): (() => void) => {
  const entry = { ...listener };

  changeListeners.add(entry);
  getChannel();

  return (): void => {
    changeListeners.delete(entry);
  };
};

// The user's records changed (made, deleted, taken over, moved): every
// listener of the user, here and in the other tabs, hears it.
const announceLocalCopiesChanged = (userId: string): void => {
  notifyChanged(userId);

  try {
    getChannel()?.postMessage({ type: "changed", userId });
  } catch (error) {
    warnLocalCopiesUnavailable(error);
  }
};

export {
  announceLocalCopiesChanged,
  announceSignedOut,
  announceTakenLocalCopies,
  type ChangeListener,
  listenForLocalCopyChanges,
  listenForTakenLocalCopy,
  type TakenListener,
};
