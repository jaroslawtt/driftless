const AppRoute = {
  ROOT: "/",
  // A pattern, not a URL: `:id` stands for one path segment. Links build the
  // URL with getDocumentPath(); the access map below matches it as is.
  DOCUMENT: "/documents/:id",
  // The print page of a stored document (ADR-0025, decision 3): the text
  // alone, printed once its pictures have loaded. A pattern, like DOCUMENT.
  DOCUMENT_PRINT: "/documents/:id/print",
  // A document not yet saved, so without an id. Its own static route, which
  // App Router matches before /documents/:id.
  NEW_DOCUMENT: "/documents/new",
  // A document's share link (ADR-0008): opening it makes the signed-in user
  // a member and leads to the document. A pattern, like DOCUMENT.
  SHARE: "/share/:token",
  // A space's share link (ADR-0020, decision 4): opening it makes the
  // signed-in user a member of the space and leads to its screen.
  SPACE_INVITE: "/space-invite/:token",
  // A published page (ADR-0029, decision 4): the snapshot of a document for
  // anyone with the link. Not in APP_ROUTE_ACCESS: open to everyone, a guest
  // and a signed-in user alike. A pattern, like DOCUMENT.
  PUBLISHED: "/p/:token",
  SIGN_IN: "/sign-in",
  SIGN_UP: "/sign-up",
  // Where a Google sign-in whose address belongs to an account with a
  // password asks for that password (ADR-0026, decision 11).
  SIGN_IN_LINK_GOOGLE: "/sign-in/link-google",
  // The page a finished Google sign-in lands on: it writes what the sign-in
  // form writes (`lastUser`, the session marker) and goes on to `next`.
  AUTH_COMPLETE: "/auth/complete",
  // A route handler, not a page: deletes a session cookie the backend has
  // rejected and redirects to sign-in (see the session package).
  SESSION_EXPIRED: "/session-expired",
  FORGOT_PASSWORD: "/forgot-password",
  // The page of a reset link, `/reset-password#token=…` (ADR-0024, decision
  // 4). Open to everyone: the link may be opened in a browser where someone
  // is signed in, and a redirect to the root would lose the reset.
  RESET_PASSWORD: "/reset-password",
  // The user's own account: password and sessions (ADR-0024).
  SETTINGS: "/settings",
  TERMS: "/terms",
  PRIVACY_POLICY: "/privacy-policy",
} as const;

// Who may open a route. SIGNED_IN: without a session cookie the proxy sends
// the visitor to sign-in. SIGNED_OUT: with a session cookie it sends them to
// the root. A route missing from APP_ROUTE_ACCESS is open to everyone.
const RouteAccess = {
  SIGNED_IN: "signed-in",
  SIGNED_OUT: "signed-out",
} as const;

// The one list of guarded URLs. `src/proxy.ts` reads it through
// getAccessRedirect(); pages link through AppRoute above. A key may hold
// `:name` segments, each matching exactly one non-empty path segment.
const APP_ROUTE_ACCESS = {
  [AppRoute.ROOT]: RouteAccess.SIGNED_IN,
  [AppRoute.DOCUMENT]: RouteAccess.SIGNED_IN,
  // Also covered by the pattern above; listed so it stays guarded if the
  // document pattern ever changes shape.
  [AppRoute.NEW_DOCUMENT]: RouteAccess.SIGNED_IN,
  [AppRoute.DOCUMENT_PRINT]: RouteAccess.SIGNED_IN,
  [AppRoute.SHARE]: RouteAccess.SIGNED_IN,
  [AppRoute.SPACE_INVITE]: RouteAccess.SIGNED_IN,
  [AppRoute.SETTINGS]: RouteAccess.SIGNED_IN,
  [AppRoute.SIGN_IN]: RouteAccess.SIGNED_OUT,
  [AppRoute.SIGN_UP]: RouteAccess.SIGNED_OUT,
  // `/sign-in` does not cover it: the keys match whole paths.
  [AppRoute.SIGN_IN_LINK_GOOGLE]: RouteAccess.SIGNED_OUT,
  // The session cookie is already set by the callback handler; without it
  // the proxy sends the visitor to sign-in.
  [AppRoute.AUTH_COMPLETE]: RouteAccess.SIGNED_IN,
  [AppRoute.FORGOT_PASSWORD]: RouteAccess.SIGNED_OUT,
} as const;

export { APP_ROUTE_ACCESS, AppRoute, RouteAccess };
