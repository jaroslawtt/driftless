import { refreshSessionExpiryMarker } from "~/libs/packages/session/session";

const NO_STORE = { "Cache-Control": "no-store" } as const;

/**
 * The route handler that writes the session's expiry marker for a session
 * opened before the marker existed (ADR-0023, decision 5; ticket
 * offline-first/03). The page calls it with `fetch` on the first online open
 * when `document.cookie` has no `session-expires`; the handler sets the
 * cookie (only a route handler or an action may) and answers
 * `{ expiresAt }` in milliseconds, which the page copies into IndexedDB. A
 * missing or rejected session is the handler's own 401 with no redirect and
 * no cookie touched (a `fetch` would follow a redirect silently); a backend
 * that cannot give the expiry is a 502 and the page goes on without offline
 * use. POST, since it sets a cookie.
 */
const postSessionExpiryResponse = async (): Promise<Response> => {
  const result = await refreshSessionExpiryMarker();

  switch (result.status) {
    case "success": {
      return Response.json(
        { expiresAt: result.expiresAt },
        { headers: NO_STORE },
      );
    }

    case "unauthorized": {
      return Response.json(
        { status: "unauthorized" },
        { status: 401, headers: NO_STORE },
      );
    }

    case "unavailable": {
      return Response.json(
        { status: "unavailable" },
        { status: 502, headers: NO_STORE },
      );
    }

    default: {
      const exhaustive: never = result;

      return exhaustive;
    }
  }
};

export { postSessionExpiryResponse };
