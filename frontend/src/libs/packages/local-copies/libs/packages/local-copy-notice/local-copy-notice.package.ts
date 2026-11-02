import { LocalCopyDatabase } from "../../constants/constants";
import { warnLocalCopiesUnavailable } from "../../helpers/helpers";
import { type LocalCopyKey } from "../../types/types";

// Tells the writers whose record another page took over or deleted
// (ADR-0014, «Уточнение 2026-10-27»): the writers of this tab directly, and
// those of the app's other tabs through a BroadcastChannel. A writer whose
// page still has unconfirmed changes writes its record again. And that the
// user signed out (ADR-0014, decision 7): every writer of that user stops
// and deletes its record.
type TakenListener = {
  key: LocalCopyKey;
  onTaken: () => void;
  onSignedOut: () => void;
};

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

const notifySignedOut = (userId: unknown): void => {
  if (typeof userId !== "string") {
    return;
  }

  for (const listener of listeners) {
    if (listener.key.userId === userId) {
      listener.onSignedOut();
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

export {
  announceSignedOut,
  announceTakenLocalCopies,
  listenForTakenLocalCopy,
  type TakenListener,
};
