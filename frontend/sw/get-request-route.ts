// The service worker's one decision, kept pure so vitest can test it. The
// generator (`scripts/generate-sw.mjs`) transpiles this file and inlines it
// into `public/sw.js`, so it must stay free of imports and of anything the
// worker's global scope lacks (ADR-0023, decisions 1 and 8).

const OFFLINE_SHELL_PATH = "/offline-shell";

const STATIC_PREFIX = "/_next/static/";

// Pages and endpoints the worker never answers for, even when the network
// fails: the session routes, the join links and the API handlers.
const IGNORED_PATH_PREFIXES = [
  "/session-expired",
  "/auth",
  "/share",
  "/space-invite",
  "/p",
  "/api",
] as const;

type RequestRoute = "navigate" | "static" | "ignore";

type RequestDescription = {
  method: string;
  url: string;
  mode: string;
  origin: string;
  hasNextActionHeader: boolean;
  hasRscHeader: boolean;
};

const isIgnoredPath = (pathname: string): boolean => {
  return IGNORED_PATH_PREFIXES.some((prefix) => {
    return pathname === prefix || pathname.startsWith(`${prefix}/`);
  });
};

// "navigate": network first, the offline shell when the network did not
// answer. "static": the cache first, then the network. "ignore": the worker
// does not touch the request. No page or RSC answer is ever stored.
const getRequestRoute = (request: RequestDescription): RequestRoute => {
  if (request.method !== "GET") {
    return "ignore";
  }

  const url = new URL(request.url);

  if (url.origin !== request.origin) {
    return "ignore";
  }

  if (
    request.hasNextActionHeader ||
    request.hasRscHeader ||
    url.searchParams.has("_rsc")
  ) {
    return "ignore";
  }

  if (url.pathname.startsWith(STATIC_PREFIX)) {
    return "static";
  }

  if (request.mode === "navigate" && !isIgnoredPath(url.pathname)) {
    return "navigate";
  }

  return "ignore";
};

export { getRequestRoute, OFFLINE_SHELL_PATH };
export type { RequestDescription, RequestRoute };
