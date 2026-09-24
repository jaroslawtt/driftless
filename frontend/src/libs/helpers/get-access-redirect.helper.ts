import { APP_ROUTE_ACCESS, AppRoute, RouteAccess } from "~/libs/enums/enums";
import { type ValueOf } from "~/libs/types/types";

// Whether `pathname` is the URL `route` describes. A `:name` segment of the
// route matches any one non-empty path segment; every other segment has to
// be equal. So "/documents/:id" matches "/documents/weekly-plan" but neither
// "/documents" nor "/documents/weekly-plan/extra".
const matchesRoute = (route: string, pathname: string): boolean => {
  const routeSegments = route.split("/");
  const pathSegments = pathname.split("/");

  if (routeSegments.length !== pathSegments.length) {
    return false;
  }

  return routeSegments.every((segment, index) => {
    const pathSegment = pathSegments[index] ?? "";

    return segment.startsWith(":")
      ? pathSegment !== ""
      : segment === pathSegment;
  });
};

const getRouteAccess = (
  pathname: string,
): null | ValueOf<typeof RouteAccess> => {
  const match = Object.entries(APP_ROUTE_ACCESS).find(([route]) => {
    return matchesRoute(route, pathname);
  });

  return match ? match[1] : null;
};

// Where the proxy sends a request for `pathname`, or null to let it through.
// The check is optimistic: it only knows whether a session cookie is present,
// not whether the backend still accepts it. A rejected cookie is caught by the
// page that calls the backend (requestApiWithSession in the session package).
const getAccessRedirect = (
  pathname: string,
  hasSession: boolean,
): null | ValueOf<typeof AppRoute> => {
  const access = getRouteAccess(pathname);

  if (access === RouteAccess.SIGNED_IN && !hasSession) {
    return AppRoute.SIGN_IN;
  }

  if (access === RouteAccess.SIGNED_OUT && hasSession) {
    return AppRoute.ROOT;
  }

  return null;
};

export { getAccessRedirect };
