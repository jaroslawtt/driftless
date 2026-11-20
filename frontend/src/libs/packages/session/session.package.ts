import {
  ApiPath,
  AuthApiPath,
  authMeResponseValidationSchema,
  type AuthSessionResponseDto,
} from "@shared/index";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { AppRoute } from "~/libs/enums/enums";
import { getPathWithNext } from "~/libs/helpers/helpers";
import {
  type ApiResponse,
  requestApi,
  type RequestApiOptions,
  requestApiStream,
} from "~/libs/packages/api/api";

// The only module that reads, sets or deletes the session cookie and the only
// one that puts the session token into a request (ADR-0005). Server actions,
// pages and the proxy call the functions below instead of touching cookies.

const SESSION_COOKIE_NAME = "session";

// The marker of the session's end for the offline shell (ADR-0023, decision
// 5): the end in milliseconds since the epoch, nothing else, so it is not
// httpOnly (the page reads it with no network). Set and deleted exactly where
// `session` is. Its reader is the offline-snapshots package.
const SESSION_EXPIRES_COOKIE_NAME = "session-expires";

const HTTP_UNAUTHORIZED = 401;

type Session = AuthSessionResponseDto["session"];

// httpOnly keeps the token away from browser scripts. Secure everywhere but
// development, where the app runs on plain http://localhost. Lax sends the
// cookie on top-level navigation from other sites (a link to the app opens
// signed in) but not on their cross-site POSTs.
const getCookieAttributes = (): {
  httpOnly: true;
  secure: boolean;
  sameSite: "lax";
  path: "/";
} => {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV !== "development",
    sameSite: "lax",
    path: "/",
  };
};

const getExpiresCookieAttributes = (): {
  httpOnly: false;
  secure: boolean;
  sameSite: "lax";
  path: "/";
} => {
  return { ...getCookieAttributes(), httpOnly: false };
};

const setExpiresCookie = (
  cookieStore: Awaited<ReturnType<typeof cookies>>,
  expiresAt: string,
): number => {
  const expires = new Date(expiresAt);

  cookieStore.set({
    name: SESSION_EXPIRES_COOKIE_NAME,
    value: String(expires.getTime()),
    ...getExpiresCookieAttributes(),
    expires,
  });

  return expires.getTime();
};

const getSessionToken = async (): Promise<string | undefined> => {
  const cookieStore = await cookies();

  return cookieStore.get(SESSION_COOKIE_NAME)?.value;
};

const deleteSessionCookie = async (): Promise<void> => {
  const cookieStore = await cookies();

  cookieStore.delete({ name: SESSION_COOKIE_NAME, ...getCookieAttributes() });
  cookieStore.delete({
    name: SESSION_EXPIRES_COOKIE_NAME,
    ...getExpiresCookieAttributes(),
  });
};

const withBearer = (
  options: RequestApiOptions,
  token: string,
): RequestApiOptions => {
  return {
    ...options,
    headers: { ...options.headers, authorization: `Bearer ${token}` },
  };
};

/**
 * Stores the session the backend opened on sign-up or sign-in. Callable only
 * from a server action or a route handler (Next forbids setting cookies while
 * a page renders). The cookie lives exactly as long as the backend session.
 */
const startSession = async (session: Session): Promise<void> => {
  const cookieStore = await cookies();

  cookieStore.set({
    name: SESSION_COOKIE_NAME,
    value: session.token,
    ...getCookieAttributes(),
    expires: new Date(session.expiresAt),
  });
  setExpiresCookie(cookieStore, session.expiresAt);
};

type SessionExpiryResult =
  | { status: "success"; expiresAt: number }
  | { status: "unauthorized" }
  | { status: "unavailable" };

/**
 * Writes the expiry marker for a session opened before it existed
 * (ADR-0023, decision 5): asks `GET /auth/me` for `session.expiresAt` and
 * sets the cookie `session-expires`. Callable only from a server action or a
 * route handler. It never redirects and never deletes a cookie: no session
 * or a 401 is `unauthorized`, a backend that does not send the field yet (a
 * frontend deployed first) or fails is `unavailable`, and the page goes on.
 */
const refreshSessionExpiryMarker = async (): Promise<SessionExpiryResult> => {
  const token = await getSessionToken();

  if (token === undefined) {
    return { status: "unauthorized" };
  }

  const result = await requestApi(
    `${ApiPath.AUTH}${AuthApiPath.ME}`,
    withBearer({ method: "GET" }, token),
  );

  if (result.status === "error") {
    return result.statusCode === HTTP_UNAUTHORIZED
      ? { status: "unauthorized" }
      : { status: "unavailable" };
  }

  const response = authMeResponseValidationSchema.safeParse(result.data);

  if (!response.success || response.data.session === undefined) {
    return { status: "unavailable" };
  }

  const expiresAt = setExpiresCookie(
    await cookies(),
    response.data.session.expiresAt,
  );

  return { status: "success", expiresAt };
};

/**
 * Whether a request carries a session cookie at all. For the proxy's
 * optimistic check: it does not ask the backend whether the session is valid.
 */
const hasSessionCookie = (requestCookies: {
  has: (name: string) => boolean;
}): boolean => {
  return requestCookies.has(SESSION_COOKIE_NAME);
};

/**
 * Whether the request's session cookie is there, read from `cookies()` in a
 * route handler. Like `hasSessionCookie` it does not ask the backend; a
 * handler that must refuse "no session" before anything else (ADR-0025,
 * decision 7, step 1) uses this one.
 */
const hasSession = async (): Promise<boolean> => {
  return (await getSessionToken()) !== undefined;
};

/**
 * A backend request on behalf of the signed-in user: adds
 * `Authorization: Bearer <token>` from the cookie. Without a cookie it
 * redirects to sign-in. On a 401 — the session was revoked on another device
 * or has expired — it redirects to the session-expired route handler, which
 * deletes the cookie: a page cannot delete cookies while it renders, and a
 * straight redirect to sign-in would be bounced back to `/` by the proxy for
 * as long as the stale cookie is there. Other errors go back to the caller.
 *
 * `next` is the path of the page making the call, for pages that cannot be
 * reached again from the root (a share link, ADR-0008): both redirects carry
 * it in `?next=`, so sign-in brings the user back. It is checked like any
 * return path (getPathWithNext); a page that passes none returns to the root.
 */
const requestApiWithSession = async (
  path: string,
  options: RequestApiOptions,
  next?: string,
): Promise<ApiResponse> => {
  const token = await getSessionToken();

  if (token === undefined) {
    redirect(getPathWithNext(AppRoute.SIGN_IN, next));
  }

  const result = await requestApi(path, withBearer(options, token));

  if (result.status === "error" && result.statusCode === HTTP_UNAUTHORIZED) {
    redirect(getPathWithNext(AppRoute.SESSION_EXPIRED, next));
  }

  return result;
};

/**
 * requestApiWithSession for a request whose caller is no longer on the page
 * that made it (the connection that sends a left document's last changes):
 * a redirect from a server action moves whatever page the user is on now.
 * No cookie and a 401 come back as `unauthorized` instead; the cookie stays,
 * and the next page that asks the backend gets the usual redirects.
 */
const requestApiWithSessionOrUnauthorized = async (
  path: string,
  options: RequestApiOptions,
): Promise<ApiResponse | { status: "unauthorized" }> => {
  const token = await getSessionToken();

  if (token === undefined) {
    return { status: "unauthorized" };
  }

  const result = await requestApi(path, withBearer(options, token));

  if (result.status === "error" && result.statusCode === HTTP_UNAUTHORIZED) {
    return { status: "unauthorized" };
  }

  return result;
};

/**
 * A backend request on behalf of the signed-in user whose body or answer is
 * a stream (ADR-0022, decision 2: attachments). Adds the Bearer header from
 * the cookie and nothing else of the browser's request: the caller names the
 * headers it passes on. No cookie, and a 401 from the backend (its body is
 * cancelled), come back as `unauthorized`: a route handler answers 401 itself,
 * with no redirect and no cookie deleted, since the browser's `fetch` or
 * `XMLHttpRequest` would follow a redirect silently. The response is the
 * backend's, body unread; a backend that cannot be reached, or an abort of
 * `init.signal`, rejects. With `isUnauthorizedPassedOn` a 401 is returned
 * as it is, body intact, for a route whose 401 can mean something else than a
 * dead session (`POST /account/google/pending`: `google-rejected`); the
 * caller then tells them apart by the body's `code`.
 */
const requestApiStreamWithSession = async (
  path: string,
  init: RequestInit & { duplex?: "half" },
  options: { isUnauthorizedPassedOn?: boolean } = {},
): Promise<Response | { status: "unauthorized" }> => {
  const token = await getSessionToken();

  if (token === undefined) {
    return { status: "unauthorized" };
  }

  const headers = new Headers(init.headers);

  headers.set("authorization", `Bearer ${token}`);

  const response = await requestApiStream(path, { ...init, headers });

  if (
    response.status === HTTP_UNAUTHORIZED &&
    !options.isUnauthorizedPassedOn
  ) {
    await response.body?.cancel().catch(() => undefined);

    return { status: "unauthorized" };
  }

  return response;
};

/**
 * Signs out: revokes the session in the backend and deletes the cookie. The
 * cookie goes whatever the backend answers — a 401 means the session is
 * already gone, and if the backend is unreachable the user still expects to
 * be signed out of this browser. Server actions only.
 */
const endSession = async (): Promise<void> => {
  const token = await getSessionToken();

  if (token !== undefined) {
    await requestApi(
      `${ApiPath.AUTH}${AuthApiPath.SIGN_OUT}`,
      withBearer({ method: "POST" }, token),
    );
  }

  await deleteSessionCookie();
};

/**
 * Forgets the session of an account the backend deleted (ADR-0024, decision
 * 12): deletes the cookie and its expiry marker, with no request (the
 * session is gone with the account). Only for an answer that says so: a 204
 * of the deletion, or a 401 of the check that follows an unknown outcome.
 * Server actions only.
 */
const closeDeletedSession = async (): Promise<void> => {
  await deleteSessionCookie();
};

/**
 * The return path a request to AppRoute.SESSION_EXPIRED carries: its own
 * `?next=`, else the `next` of its Referer when the Referer is a
 * /session-expired URL. Unchecked: the caller passes it to getPathWithNext.
 *
 * The Referer is there for a server action's 401: the action answers with
 * `x-action-redirect: /session-expired?next=…`, Next 16's router puts that URL
 * into the address bar and then fetches `/session-expired?_rsc=…` without the
 * query, so the handler sees no `next` while the Referer (the address bar)
 * still has it (ticket collaboration-debt/01). A Referer naming any other
 * page is no return path: a page that passes no `next` returns to the root.
 * The Referer is outside input like the query, which anyone can craft, so
 * its origin is not compared: what it yields is only ever a local path.
 */
const getSessionExpiredNext = (request: Request): null | string => {
  const query = new URL(request.url).searchParams;

  if (query.has("next")) {
    return query.get("next");
  }

  const referer = request.headers.get("referer");

  if (referer === null || !URL.canParse(referer)) {
    return null;
  }

  const refererUrl = new URL(referer);

  return refererUrl.pathname === AppRoute.SESSION_EXPIRED
    ? refererUrl.searchParams.get("next")
    : null;
};

/**
 * The GET handler behind AppRoute.SESSION_EXPIRED. It deletes the cookie only
 * after the backend confirms it rejects the token, so a link to this URL from
 * another site cannot sign a user out of a live session. With a live session,
 * or when the backend fails (5xx, unreachable) and says nothing about the
 * session, the cookie stays and the user goes back to the root, where the
 * error page offers a retry and sign-out. With no cookie, to sign-in.
 *
 * The request's `next` (getSessionExpiredNext: the query, else the Referer)
 * goes on to sign-in, checked again: anyone can build a link to this URL. A
 * live session ignores it — the page that sent the user here got a 401 for
 * it, and going back would only loop. Next always passes the request; a call
 * without one has no `next`.
 */
const closeRejectedSession = async (request?: Request): Promise<never> => {
  const next = request === undefined ? null : getSessionExpiredNext(request);
  const token = await getSessionToken();

  if (token === undefined) {
    redirect(getPathWithNext(AppRoute.SIGN_IN, next));
  }

  const result = await requestApi(
    `${ApiPath.AUTH}${AuthApiPath.ME}`,
    withBearer({ method: "GET" }, token),
  );

  if (result.status === "error" && result.statusCode === HTTP_UNAUTHORIZED) {
    await deleteSessionCookie();
    redirect(getPathWithNext(AppRoute.SIGN_IN, next));
  }

  redirect(AppRoute.ROOT);
};

export {
  closeDeletedSession,
  closeRejectedSession,
  endSession,
  hasSession,
  hasSessionCookie,
  refreshSessionExpiryMarker,
  requestApiStreamWithSession,
  requestApiWithSession,
  requestApiWithSessionOrUnauthorized,
  type SessionExpiryResult,
  startSession,
};
