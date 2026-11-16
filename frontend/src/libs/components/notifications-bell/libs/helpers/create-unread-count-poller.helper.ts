import { NotificationsPollRule } from "../constants/constants";
import { type UnreadCountRead } from "../types/types";

type Options = {
  // One read of the count; may reject, which is an `error`.
  read: () => Promise<UnreadCountRead>;
  onCount: (unreadCount: number) => void;
  // The route handler said 401. The poll has stopped itself; the owner goes
  // to /session-expired.
  onUnauthorized: () => void;
};

type UnreadCountPoller = {
  // Reads at once, and then every INTERVAL_MS while the tab is visible and
  // on every return to the tab and the window, until `stop`.
  start: () => void;
  // Asks for a read: taken at once if the last one was MIN_GAP_MS ago or
  // more, else once when the gap is over, however many ask meanwhile.
  request: () => void;
  // A newer count arrived by another way (the list): an answer still out is
  // older and is dropped.
  supersede: () => void;
  // Cancels the timers and the listeners; no answer is applied after it.
  stop: () => void;
};

// The unread count's poll (ADR-0021, decision 1; ticket notifications/05):
// plain TypeScript, so the timers, the 5 s coalescing, the 429 wait and the
// stop on a 401 are tested without React.
//
// - A visible tab reads every 30 s; a hidden one has no timer.
// - A return to the tab (`visibilitychange` to visible), `focus`, the opening
//   of the popover and a room's comment notice are `request`s; none closer
//   than 5 s to the previous read, they wait for the gap and make one read.
// - A read that fails or is lost is skipped silently; the count shown stays.
// - A 429 skips every read until its `Retry-After`.
// - A 401 stops the poll and tells the owner once.
// - `stop` bumps a generation, so an answer still out when the page, the
//   user or the bell goes away applies nothing (the epoch of the comments
//   panel).
const createUnreadCountPoller = ({
  read,
  onCount,
  onUnauthorized,
}: Options): UnreadCountPoller => {
  let generation = 0;
  let isStarted = false;
  let isReading = false;
  let isReadAgain = false;
  let lastReadAt = Number.NEGATIVE_INFINITY;
  let blockedUntil = Number.NEGATIVE_INFINITY;
  let timer: null | ReturnType<typeof setTimeout> = null;
  let deferred: null | ReturnType<typeof setTimeout> = null;

  const isVisible = (): boolean => document.visibilityState !== "hidden";

  const clearTimer = (): void => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const clearDeferred = (): void => {
    if (deferred !== null) {
      clearTimeout(deferred);
      deferred = null;
    }
  };

  const scheduleTimer = (): void => {
    clearTimer();

    if (!isStarted || !isVisible()) {
      return;
    }

    timer = setTimeout(() => {
      timer = null;
      request();
      scheduleTimer();
    }, NotificationsPollRule.INTERVAL_MS);
  };

  const readNow = async (): Promise<void> => {
    const current = generation;

    isReading = true;
    lastReadAt = Date.now();
    clearDeferred();
    scheduleTimer();

    const result = await read().catch(
      (): UnreadCountRead => ({ status: "error" }),
    );

    if (current !== generation) {
      return;
    }

    isReading = false;

    switch (result.status) {
      case "success": {
        onCount(result.unreadCount);
        break;
      }
      case "unauthorized": {
        stop();
        onUnauthorized();

        return;
      }
      case "rate-limited": {
        blockedUntil =
          Date.now() +
          (result.retryAfterSeconds ??
            NotificationsPollRule.DEFAULT_RETRY_AFTER_SECONDS) *
            1000;
        break;
      }
      case "error": {
        break;
      }
    }

    if (isReadAgain) {
      isReadAgain = false;
      request();
    }
  };

  const request = (): void => {
    if (!isStarted) {
      return;
    }

    const now = Date.now();

    if (now < blockedUntil) {
      return;
    }

    if (isReading) {
      isReadAgain = true;

      return;
    }

    const wait = lastReadAt + NotificationsPollRule.MIN_GAP_MS - now;

    if (wait <= 0) {
      void readNow();
    } else if (deferred === null) {
      deferred = setTimeout(() => {
        deferred = null;
        request();
      }, wait);
    }
  };

  const onVisibilityChange = (): void => {
    if (isVisible()) {
      request();
      scheduleTimer();
    } else {
      clearTimer();
      clearDeferred();
    }
  };

  const onFocus = (): void => {
    request();
  };

  const stop = (): void => {
    generation += 1;
    isStarted = false;
    isReading = false;
    isReadAgain = false;
    clearTimer();
    clearDeferred();
    document.removeEventListener("visibilitychange", onVisibilityChange);
    window.removeEventListener("focus", onFocus);
  };

  return {
    start: (): void => {
      if (isStarted) {
        return;
      }

      isStarted = true;
      document.addEventListener("visibilitychange", onVisibilityChange);
      window.addEventListener("focus", onFocus);
      request();
      scheduleTimer();
    },
    request,
    supersede: (): void => {
      // The read that is out belongs to an older generation now.
      generation += 1;
      isReading = false;
    },
    stop,
  };
};

export { createUnreadCountPoller, type UnreadCountPoller };
