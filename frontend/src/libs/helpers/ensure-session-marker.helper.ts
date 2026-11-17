import {
  readSessionExpiryCookie,
  recordSessionMarker,
} from "~/libs/packages/offline-snapshots/offline-snapshots";

const SESSION_EXPIRY_PATH = "/api/session/expiry";

/**
 * Makes sure the browser holds the session's end, for the offline shell
 * (ADR-0023, decision 5): the cookie `session-expires` and its copy in
 * IndexedDB. A session opened after sign-in has both; one opened before the
 * epic has neither, so the first online open asks the route handler, which
 * writes the cookie from `GET /auth/me`, and then the copy is made from the
 * cookie. Offline, or on any failure, it does nothing: the next open tries
 * again. Imported from its own file, not the helpers barrel, which the
 * server-rendered pages read.
 */
const ensureSessionMarker = async (userId: string): Promise<boolean> => {
  if (readSessionExpiryCookie() === null) {
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      return false;
    }

    try {
      const response = await fetch(SESSION_EXPIRY_PATH, {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
      });

      if (!response.ok) {
        return false;
      }
    } catch {
      return false;
    }
  }

  return await recordSessionMarker(userId);
};

export { ensureSessionMarker };
