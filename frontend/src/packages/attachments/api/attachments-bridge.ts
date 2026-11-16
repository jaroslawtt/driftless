import { ATTACHMENT_NAME_HEADER, AttachmentsApiPath } from "@shared/index";
import { z } from "zod";
import { getAttachmentsApiPath } from "../libs/helpers/helpers";
import { requestApiStreamWithSession } from "~/libs/packages/session/session";

// How long the bridge waits for the backend: a whole upload (the backend
// answers after the last byte, 25 MiB over a slow link) and, for a download,
// the answer's headers only (the body then streams for as long as it takes).
const UPLOAD_TIMEOUT_MS = 10 * 60 * 1000;
const DOWNLOAD_HEADERS_TIMEOUT_MS = 30 * 1000;

const HTTP_CLIENT_CLOSED_REQUEST = 499;

const NO_STORE = { "Cache-Control": "no-store" } as const;

// What of the backend's file answer reaches the browser, unchanged
// (ADR-0022, decision 7): the type and the headers that keep it from running
// as a page, the cache rules and the validator of the 304.
const DOWNLOAD_HEADERS = [
  "content-type",
  "content-length",
  "content-disposition",
  "etag",
  "cache-control",
  "x-content-type-options",
  "content-security-policy",
] as const;

const idSchema = z.guid();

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

/**
 * POST /api/documents/<documentId>/attachments (ADR-0022, decision 2): the
 * browser's upload, streamed to POST /documents/:id/attachments with the
 * session cookie turned into a Bearer header. `request.body` goes on as a
 * stream (`duplex: "half"`), never read here; only `Content-Length` and the
 * name header are copied, so the browser's `Cookie` and everything else stay
 * behind. The backend checks the length against the bytes it counts, so a
 * body cut anywhere on the way is refused, not saved. A client that leaves
 * aborts the backend request through `request.signal`. The path is outside
 * `proxy.ts`'s matcher: the proxy would clone and cut the body at 10 MB.
 */
const postAttachmentResponse = async (
  request: Request,
  documentId: string,
): Promise<Response> => {
  const id = idSchema.safeParse(documentId);

  if (!id.success) {
    return json({ message: "Document not found" }, 404);
  }

  const headers = new Headers();
  const length = request.headers.get("content-length");
  const name = request.headers.get(ATTACHMENT_NAME_HEADER);

  if (length !== null) {
    headers.set("content-length", length);
  }

  if (name !== null) {
    headers.set(ATTACHMENT_NAME_HEADER, name);
  }

  const timeout = AbortSignal.timeout(UPLOAD_TIMEOUT_MS);

  let upstream: Response | { status: "unauthorized" };

  try {
    upstream = await requestApiStreamWithSession(
      getAttachmentsApiPath(AttachmentsApiPath.ROOT, id.data),
      {
        method: "POST",
        headers,
        body: request.body,
        duplex: "half",
        signal: AbortSignal.any([request.signal, timeout]),
      },
    );
  } catch {
    return getFailureResponse(request, timeout.aborted);
  }

  if (!(upstream instanceof Response)) {
    return unauthorized();
  }

  const response = upstream;

  if (response.status === 201) {
    const text = await response.text().catch(() => "");

    return new Response(text, {
      status: 201,
      headers: { "Content-Type": "application/json", ...NO_STORE },
    });
  }

  return await passOnRefusal(response);
};

/**
 * GET /api/documents/<documentId>/attachments/<attachmentId> (ADR-0022,
 * decisions 2 and 7): the file, streamed from the backend. The backend's
 * answer reaches the browser with its body unread and its security headers
 * unchanged (`DOWNLOAD_HEADERS`), a 304 included: the browser's
 * `If-None-Match` goes to the backend, which answers it only after the access
 * check. A refusal keeps its status and JSON body. A client that leaves
 * cancels the backend request; a backend that dies mid-body ends the
 * client's response.
 */
const getAttachmentResponse = async (
  request: Request,
  documentId: string,
  attachmentId: string,
): Promise<Response> => {
  const document = idSchema.safeParse(documentId);
  const attachment = idSchema.safeParse(attachmentId);

  if (!document.success || !attachment.success) {
    return json({ message: "Attachment not found" }, 404);
  }

  const headers = new Headers();
  const ifNoneMatch = request.headers.get("if-none-match");

  if (ifNoneMatch !== null) {
    headers.set("if-none-match", ifNoneMatch);
  }

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, DOWNLOAD_HEADERS_TIMEOUT_MS);

  let upstream: Response | { status: "unauthorized" };

  try {
    upstream = await requestApiStreamWithSession(
      getAttachmentsApiPath(
        AttachmentsApiPath.$ATTACHMENT_ID,
        document.data,
        attachment.data,
      ),
      {
        method: "GET",
        headers,
        signal: AbortSignal.any([request.signal, controller.signal]),
      },
    );
  } catch {
    return getFailureResponse(request, timedOut);
  } finally {
    clearTimeout(timer);
  }

  if (!(upstream instanceof Response)) {
    return unauthorized();
  }

  const response = upstream;

  if (response.status !== 200 && response.status !== 304) {
    return await passOnRefusal(response);
  }

  const passed = new Headers();

  for (const name of DOWNLOAD_HEADERS) {
    const value = response.headers.get(name);

    if (value !== null) {
      passed.set(name, value);
    }
  }

  if (response.status === 304) {
    // A 304 has no body to pass on: release the backend's connection.
    await response.body?.cancel().catch(() => undefined);
  }

  return new Response(response.status === 304 ? null : response.body, {
    status: response.status,
    headers: passed,
  });
};

export { getAttachmentResponse, postAttachmentResponse };
