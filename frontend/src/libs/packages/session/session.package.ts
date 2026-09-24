import {
  ApiPath,
  AuthApiPath,
  type AuthSessionResponseDto,
} from "@shared/index";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { AppRoute } from "~/libs/enums/enums";
import {
  type ApiResponse,
  requestApi,
  type RequestApiOptions,
} from "~/libs/packages/api/api";

// The only module that reads, sets or deletes the session cookie and the only
// one that puts the session token into a request (ADR-0005). Server actions,
// pages and the proxy call the functions below instead of touching cookies.

const SESSION_COOKIE_NAME = "session";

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

const getSessionToken = async (): Promise<string | undefined> => {
  const cookieStore = await cookies();

  return cookieStore.get(SESSION_COOKIE_NAME)?.value;
};

const deleteSessionCookie = async (): Promise<void> => {
  const cookieStore = await cookies();

  cookieStore.delete({ name: SESSION_COOKIE_NAME, ...getCookieAttributes() });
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
 * A backend request on behalf of the signed-in user: adds
 * `Authorization: Bearer <token>` from the cookie. Without a cookie it
 * redirects to sign-in. On a 401 — the session was revoked on another device
 * or has expired — it redirects to the session-expired route handler, which
 * deletes the cookie: a page cannot delete cookies while it renders, and a
 * straight redirect to sign-in would be bounced back to `/` by the proxy for
 * as long as the stale cookie is there. Other errors go back to the caller.
 */
const requestApiWithSession = async (
  path: string,
  options: RequestApiOptions,
): Promise<ApiResponse> => {
  const token = await getSessionToken();

  if (token === undefined) {
    redirect(AppRoute.SIGN_IN);
  }

  const result = await requestApi(path, withBearer(options, token));

  if (result.status === "error" && result.statusCode === HTTP_UNAUTHORIZED) {
    redirect(AppRoute.SESSION_EXPIRED);
  }

  return result;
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
 * The GET handler behind AppRoute.SESSION_EXPIRED. It deletes the cookie only
 * after the backend confirms it rejects the token, so a link to this URL from
 * another site cannot sign a user out of a live session. With a live session,
 * or when the backend fails (5xx, unreachable) and says nothing about the
 * session, the cookie stays and the user goes back to the root, where the
 * error page offers a retry and sign-out. With no cookie, to sign-in.
 */
const closeRejectedSession = async (): Promise<never> => {
  const token = await getSessionToken();

  if (token === undefined) {
    redirect(AppRoute.SIGN_IN);
  }

  const result = await requestApi(
    `${ApiPath.AUTH}${AuthApiPath.ME}`,
    withBearer({ method: "GET" }, token),
  );

  if (result.status === "error" && result.statusCode === HTTP_UNAUTHORIZED) {
    await deleteSessionCookie();
    redirect(AppRoute.SIGN_IN);
  }

  redirect(AppRoute.ROOT);
};

export {
  closeRejectedSession,
  endSession,
  hasSessionCookie,
  requestApiWithSession,
  startSession,
};
