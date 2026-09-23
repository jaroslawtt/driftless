import { APP_ROUTE_ACCESS, AppRoute, RouteAccess } from "~/libs/enums/enums";
import { type ValueOf } from "~/libs/types/types";

type GuardedRoute = keyof typeof APP_ROUTE_ACCESS;

const isGuardedRoute = (pathname: string): pathname is GuardedRoute => {
  return Object.hasOwn(APP_ROUTE_ACCESS, pathname);
};

// Where the proxy sends a request for `pathname`, or null to let it through.
// The check is optimistic: it only knows whether a session cookie is present,
// not whether the backend still accepts it. A rejected cookie is caught by the
// page that calls the backend (requestApiWithSession in the session package).
const getAccessRedirect = (
  pathname: string,
  hasSession: boolean,
): null | ValueOf<typeof AppRoute> => {
  if (!isGuardedRoute(pathname)) {
    return null;
  }

  const access = APP_ROUTE_ACCESS[pathname];

  if (access === RouteAccess.SIGNED_IN && !hasSession) {
    return AppRoute.SIGN_IN;
  }

  if (access === RouteAccess.SIGNED_OUT && hasSession) {
    return AppRoute.ROOT;
  }

  return null;
};

export { getAccessRedirect };
