import { ApiPath } from "@shared/index";
import { z } from "zod";

const DEFAULT_API_BASE_URL = "http://localhost:3001";
// The backend's websocket origin in development: the same server as the API.
const DEFAULT_COLLABORATION_URL = "ws://localhost:3001";
const GENERIC_ERROR_MESSAGE = "Something went wrong. Please try again.";

type HttpMethod = "DELETE" | "GET" | "PATCH" | "POST" | "PUT";

type RequestApiOptions = {
  method: HttpMethod;
  headers?: Record<string, string>;
  // Serialized as JSON. Leave it out for a request without a body (GET).
  body?: unknown;
};

// The backend's answer as the Next server sees it. `data` is unchecked JSON —
// the caller validates it against the shared Zod schema before using it — and
// null when the response has no body (204). `statusCode` lets a caller tell a
// 401 from other errors; it is null when the backend was not reached. This is
// not an action result: an action maps it to `ActionResult` before returning
// anything to the browser.
type ApiResponse =
  | { status: "success"; statusCode: number; data: unknown }
  | {
      status: "error";
      statusCode: null | number;
      message: string;
      // The backend's machine-readable `code` next to the message, where the
      // answer has one (a restore refusal, a ticket refusal); absent else.
      code?: string;
      // The seconds a 429's `Retry-After` names, where the answer has a
      // whole number of them (a route handler that passes a 429 on).
      retryAfterSeconds?: number;
    };

type ErrorBody = {
  message?: unknown;
  code?: unknown;
};

const readBody = async (response: Response): Promise<unknown> => {
  // Read as text rather than json(): a 204 or an empty body has nothing to
  // parse, and json() would throw on it.
  const text = await response.text();

  return text === "" ? null : (JSON.parse(text) as unknown);
};

const readErrorBody = async (
  response: Response,
): Promise<{ message: string; code?: string }> => {
  const body = (await readBody(response).catch(() => null)) as ErrorBody | null;

  return {
    message:
      typeof body?.message === "string" ? body.message : GENERIC_ERROR_MESSAGE,
    ...(typeof body?.code === "string" ? { code: body.code } : {}),
  };
};

/**
 * Server-side request to the backend. Runs on the Next server only (server
 * actions, server components, route handlers), so the backend URL never
 * reaches the browser and no CORS is involved. Requests that need the session
 * go through `requestApiWithSession` from the session package, which adds the
 * `Authorization` header.
 */
const requestApi = async (
  path: string,
  { method, headers = {}, body }: RequestApiOptions,
): Promise<ApiResponse> => {
  const baseUrl = process.env["API_BASE_URL"] ?? DEFAULT_API_BASE_URL;
  const hasBody = body !== undefined;

  let response: Response;

  try {
    response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: hasBody
        ? { ...headers, "content-type": "application/json" }
        : headers,
      ...(hasBody ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    return {
      status: "error",
      statusCode: null,
      message: GENERIC_ERROR_MESSAGE,
    };
  }

  if (!response.ok) {
    const retryAfter = response.headers.get("retry-after");

    return {
      status: "error",
      statusCode: response.status,
      ...(await readErrorBody(response)),
      ...(retryAfter !== null && /^\d{1,6}$/u.test(retryAfter)
        ? { retryAfterSeconds: Number(retryAfter) }
        : {}),
    };
  }

  try {
    return {
      status: "success",
      statusCode: response.status,
      data: await readBody(response),
    };
  } catch {
    return {
      status: "error",
      statusCode: response.status,
      message: GENERIC_ERROR_MESSAGE,
    };
  }
};

/**
 * A request whose body or answer is a stream (ADR-0022: attachments), which
 * `requestApi` cannot carry because it serializes JSON and reads the answer
 * whole. Returns the backend's response untouched, body unread; rejects when
 * the backend cannot be reached or `init.signal` aborts. Like `requestApi` it
 * runs on the Next server only, and the session package adds the token.
 */
const requestApiStream = async (
  path: string,
  init: RequestInit & { duplex?: "half" },
): Promise<Response> => {
  const baseUrl = process.env["API_BASE_URL"] ?? DEFAULT_API_BASE_URL;

  // `credentials: "omit"`: on a 401 undici would otherwise try to repeat the
  // request with credentials and fail ("expected non-null body source") when
  // the body is a stream, hiding the 401 behind a network error. The bridge
  // sends its own Authorization header, so nothing is lost.
  return await fetch(`${baseUrl}${path}`, { credentials: "omit", ...init });
};

// COLLABORATION_URL: where the browser opens the collaboration websocket
// (ADR-0010, decision 3) — a ws: or wss: URL with no path, query or
// fragment, the backend's websocket origin; wss: only in production, where
// the page itself is served over https. Read on the server only, like
// API_BASE_URL, and handed to the browser with each ticket, so it is not
// baked into the bundle at build. Unset, the dev backend.
const collaborationUrlSchema = z.url({ protocol: /^wss?$/ }).refine((value) => {
  // Zod runs the refinement after a failed format check too.
  if (!URL.canParse(value)) {
    return false;
  }

  const url = new URL(value);

  return (
    (url.pathname === "/" || url.pathname === "") &&
    url.search === "" &&
    url.hash === "" &&
    (process.env.NODE_ENV !== "production" || url.protocol === "wss:")
  );
});

// The last COLLABORATION_URL reported as unusable: each bad value is logged
// once, not on every ticket.
let reportedCollaborationUrl: null | string = null;

/**
 * The collaboration endpoint the browser connects to:
 * `<COLLABORATION_URL>/collaboration`, to which the client adds
 * `/<protocol>/<documentId>?ticket=…`. null when COLLABORATION_URL is not
 * a websocket origin (logged on the server once per value): the caller
 * answers with its generic error rather than send the browser somewhere
 * unchecked, and the page stays Offline.
 */
const getCollaborationUrl = (): null | string => {
  const raw = process.env["COLLABORATION_URL"] ?? DEFAULT_COLLABORATION_URL;
  const parsed = collaborationUrlSchema.safeParse(raw);

  if (!parsed.success) {
    if (reportedCollaborationUrl !== raw) {
      reportedCollaborationUrl = raw;
      console.error(
        "COLLABORATION_URL is not a websocket origin (ws: or wss:, wss: in production, no path): live editing cannot connect.",
      );
    }

    return null;
  }

  const { protocol, host } = new URL(parsed.data);

  return `${protocol}//${host}${ApiPath.COLLABORATION}`;
};

export {
  type ApiResponse,
  GENERIC_ERROR_MESSAGE,
  getCollaborationUrl,
  requestApi,
  type RequestApiOptions,
  requestApiStream,
};
