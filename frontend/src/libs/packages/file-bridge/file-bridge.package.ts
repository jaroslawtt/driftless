import { requestApiStream } from "~/libs/packages/api/api";
import { requestApiStreamWithSession } from "~/libs/packages/session/session";

// How long a download waits for the backend's answer headers; the body then
// streams for as long as it takes.
const DOWNLOAD_HEADERS_TIMEOUT_MS = 30 * 1000;

const HTTP_CLIENT_CLOSED_REQUEST = 499;

const NO_STORE = { "Cache-Control": "no-store" } as const;

// The statuses of a refusal the browser acts on, and so passed on with the
// backend's own `{ code?, message }` body. Anything else (a 5xx, an odd
// status) becomes the bridge's generic 502, so no backend detail leaks.
const PASSED_ON_STATUSES: ReadonlySet<number> = new Set([
  400, 403, 404, 409, 411, 413, 422, 429, 503,
]);

const json = (
  body: unknown,
  status: number,
  headers: Record<string, string> = {},
): Response => {
  return Response.json(body, { status, headers: { ...NO_STORE, ...headers } });
};

const unauthorized = (): Response => {
  return json({ status: "unauthorized" }, 401);
};

const badGateway = (): Response => {
  return json({ message: "The file service is unavailable." }, 502);
};

const gatewayTimeout = (): Response => {
  return json({ message: "The file service took too long to answer." }, 504);
};

// The backend's refusal as the browser gets it: its status, its JSON body
// (`{ code?, message }`, small) and a `Retry-After` of a 429.
const passOnRefusal = async (upstream: Response): Promise<Response> => {
  if (!PASSED_ON_STATUSES.has(upstream.status)) {
    await upstream.body?.cancel().catch(() => undefined);

    return badGateway();
  }

  const retryAfter = upstream.headers.get("retry-after");
  const text = await upstream.text().catch(() => "");

  try {
    JSON.parse(text);
  } catch {
    return badGateway();
  }

  return new Response(text, {
    status: upstream.status,
    headers: {
      "Content-Type": "application/json",
      ...NO_STORE,
      ...(retryAfter !== null && /^\d{1,6}$/u.test(retryAfter)
        ? { "Retry-After": retryAfter }
        : {}),
    },
  });
};

// A request that failed before an answer: the client left (nobody reads the
// answer), the timeout ran out (504) or the backend did not answer (502).
const getFailureResponse = (request: Request, timedOut: boolean): Response => {
  if (request.signal.aborted) {
    return new Response(null, { status: HTTP_CLIENT_CLOSED_REQUEST });
  }

  return timedOut ? gatewayTimeout() : badGateway();
};

type FileResponseOptions = {
  // Set for a route that has no session: these headers (the client's
  // address, never a credential) are added to the request, and neither the
  // session cookie nor a Bearer token is used. Null keeps the session.
  anonymousHeaders?: Record<string, string> | null;
};

/**
 * A file the backend streams, passed to the browser by a route handler
 * (ADR-0022, decisions 2 and 7; ADR-0024, decision 9): the backend's body
 * unread and only the `headers` named, unchanged, a 304 and a 204 included. The
 * browser's `If-None-Match` goes to the backend, which answers it only after
 * its access check. No session, or a backend 401, is the handler's own 401
 * with no redirect (a browser's image or `fetch` would follow one silently).
 * A refusal keeps its status and JSON body. A client that leaves cancels the
 * backend request; a backend that dies mid-body ends the client's response.
 */
const getFileResponse = async (
  request: Request,
  path: string,
  headers: readonly string[],
  { anonymousHeaders = null }: FileResponseOptions = {},
): Promise<Response> => {
  const sent = new Headers();
  const ifNoneMatch = request.headers.get("if-none-match");

  if (ifNoneMatch !== null) {
    sent.set("if-none-match", ifNoneMatch);
  }

  for (const [name, value] of Object.entries(anonymousHeaders ?? {})) {
    sent.set(name, value);
  }

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, DOWNLOAD_HEADERS_TIMEOUT_MS);

  let upstream: Response | { status: "unauthorized" };

  try {
    const init = {
      method: "GET",
      headers: sent,
      signal: AbortSignal.any([request.signal, controller.signal]),
    };

    // A route with no session (a published page's picture, ADR-0029): the
    // cookie is never read and no Authorization goes to the backend.
    upstream =
      anonymousHeaders === null
        ? await requestApiStreamWithSession(path, init)
        : await requestApiStream(path, init);
  } catch {
    return getFailureResponse(request, timedOut);
  } finally {
    clearTimeout(timer);
  }

  if (!(upstream instanceof Response)) {
    return unauthorized();
  }

  const response = upstream;

  if (
    response.status !== 200 &&
    response.status !== 204 &&
    response.status !== 304
  ) {
    return await passOnRefusal(response);
  }

  const passed = new Headers();

  for (const name of headers) {
    const value = response.headers.get(name);

    if (value !== null) {
      passed.set(name, value);
    }
  }

  // A 304 and a 204 (an export's preflight: the checks passed, no file) have
  // no body to pass on: release the backend's connection.
  const hasNoBody = response.status === 304 || response.status === 204;

  if (hasNoBody) {
    await response.body?.cancel().catch(() => undefined);
  }

  return new Response(hasNoBody ? null : response.body, {
    status: response.status,
    headers: passed,
  });
};

export {
  getFailureResponse,
  getFileResponse,
  json,
  NO_STORE,
  passOnRefusal,
  unauthorized,
};
