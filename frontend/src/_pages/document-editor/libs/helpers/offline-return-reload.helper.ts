// The return of the network on an offline document page (ADR-0023, decision
// 10; ticket offline-first/07): the page reloads onto the document's own
// address once its local copy is written. These helpers keep that reload from
// looping when the network flaps or the server is still unreachable (the
// service worker then serves the offline shell again, whose page would reload
// on the next `online`).

// How long after a return-reload another one is refused.
const OFFLINE_RETURN_RELOAD_GAP = 15_000;
// How long the copy may take to reach IndexedDB before the page stays put.
const OFFLINE_RETURN_WRITE_TIMEOUT = 5000;
const POLL_INTERVAL = 50;

const getKey = (documentId: string): string =>
  `offline-return-reload:${documentId}`;

const isOfflineReloadAllowed = (documentId: string, now: number): boolean => {
  try {
    const last = Number(window.sessionStorage.getItem(getKey(documentId)));

    return !(
      Number.isFinite(last) &&
      last > 0 &&
      now - last < OFFLINE_RETURN_RELOAD_GAP
    );
  } catch {
    return true;
  }
};

const markOfflineReload = (documentId: string, now: number): void => {
  try {
    window.sessionStorage.setItem(getKey(documentId), String(now));
  } catch {
    // No session storage: the reload still goes, only the guard is lost.
  }
};

// Resolves true as soon as `isDone` says so, false after `timeout` ms.
const waitUntilWritten = (
  isDone: () => boolean,
  timeout: number,
): Promise<boolean> => {
  const startedAt = Date.now();

  return new Promise((resolve) => {
    const check = (): void => {
      if (isDone()) {
        resolve(true);
      } else if (Date.now() - startedAt >= timeout) {
        resolve(false);
      } else {
        setTimeout(check, POLL_INTERVAL);
      }
    };

    check();
  });
};

export {
  isOfflineReloadAllowed,
  markOfflineReload,
  OFFLINE_RETURN_RELOAD_GAP,
  OFFLINE_RETURN_WRITE_TIMEOUT,
  waitUntilWritten,
};
