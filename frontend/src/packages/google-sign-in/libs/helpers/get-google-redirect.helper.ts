import { AppRoute } from "~/libs/enums/enums";
import { getPathWithNext } from "~/libs/helpers/helpers";

// A 302 with a relative `Location` (valid since RFC 7231), so the handler
// never builds an address from a request URL that a proxy may have rewritten.
// Cookies set through `cookies()` are merged into it by Next.
const redirectTo = (location: string): Response => {
  return new Response(null, {
    status: 302,
    headers: { Location: location, "Cache-Control": "no-store" },
  });
};

// `/sign-in?status=…`, keeping the return path when there is one.
const getSignInStatusPath = (status: string, next: unknown): string => {
  const path = getPathWithNext(AppRoute.SIGN_IN, next);
  const separator = path.includes("?") ? "&" : "?";

  return `${path}${separator}status=${status}`;
};

// `/settings?google=…`: where the link flow of the settings page returns.
const getSettingsStatusPath = (status: string): string => {
  return `${AppRoute.SETTINGS}?google=${status}`;
};

export { getSettingsStatusPath, getSignInStatusPath, redirectTo };
