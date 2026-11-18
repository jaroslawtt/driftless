import { type NextRequest, NextResponse } from "next/server";
import { getAccessRedirect } from "~/libs/helpers/helpers";
import { hasSessionCookie } from "~/libs/packages/session/session";

// Next 16 renamed middleware to proxy (node_modules/next/dist/docs/01-app/
// 01-getting-started/16-proxy.md). The first line of defence for the routes
// listed in APP_ROUTE_ACCESS: it redirects before anything renders. It only
// checks that a session cookie exists; whether the backend still accepts it is
// checked by the page itself (getCurrentUser → requestApiWithSession).
export const proxy = (request: NextRequest): NextResponse => {
  const target = getAccessRedirect(
    request.nextUrl,
    hasSessionCookie(request.cookies),
  );

  return target === null
    ? NextResponse.next()
    : NextResponse.redirect(new URL(target, request.url));
};

// Next reads `config` statically at build time: it has to be declared with an
// inline `export const`, a re-export at the end of the file is rejected.
export const config = {
  // Everything but Next's own assets and static files, named by extension so
  // that a route with a dot in it (a future /users/ada.lovelace) still goes
  // through the proxy. The route list itself lives in APP_ROUTE_ACCESS; the
  // matcher must be a literal Next can read at build time. The attachment
  // route handlers are left out too (ADR-0022, decision 2): running the proxy
  // clones the request body and cuts an upload at 10 MB, so the handlers
  // check the session themselves (a cookie, then a Bearer the backend checks).
  // The service worker file is left out as well (ADR-0023, decision 8): it
  // must come without a redirect, whatever the session. So is the avatar's
  // route handler (ADR-0024, decision 9), which checks the session as the
  // attachments' do.
  matcher: [
    "/((?!_next/static|_next/image|sw\\.js$|api/documents/[^/]+/attachments(?:/|$)|api/users/[^/]+/avatar$|.*\\.(?:ico|png|svg|jpg|jpeg|webp|gif|txt|xml|webmanifest|woff2?)$).*)",
  ],
};
