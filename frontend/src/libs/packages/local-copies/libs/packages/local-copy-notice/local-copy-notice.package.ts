import { LocalCopyDatabase } from "../../constants/constants";
import { warnLocalCopiesUnavailable } from "../../helpers/helpers";
import { type LocalCopyKey } from "../../types/types";

// Tells the writers whose record another page took over or deleted
// (ADR-0014, «Уточнение 2026-10-27»): the writers of this tab directly, and
// those of the app's other tabs through a BroadcastChannel. A writer whose
// page still has unconfirmed changes writes its record again.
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
        : new BroadcastChannel(LocalCopyDatabase.CHANNEL_NAME);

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

export {
  announceTakenLocalCopies,
  listenForTakenLocalCopy,
  type TakenListener,
};
