const DEFAULT_API_BASE_URL = "http://localhost:3001";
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
  | { status: "error"; statusCode: null | number; message: string };

type ErrorBody = {
  message?: unknown;
};

const readBody = async (response: Response): Promise<unknown> => {
  // Read as text rather than json(): a 204 or an empty body has nothing to
  // parse, and json() would throw on it.
  const text = await response.text();

  return text === "" ? null : (JSON.parse(text) as unknown);
};

const readErrorMessage = async (response: Response): Promise<string> => {
  const body = (await readBody(response).catch(() => null)) as ErrorBody | null;

  return typeof body?.message === "string"
    ? body.message
    : GENERIC_ERROR_MESSAGE;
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
    return {
      status: "error",
      statusCode: response.status,
      message: await readErrorMessage(response),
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

export {
  type ApiResponse,
  GENERIC_ERROR_MESSAGE,
  requestApi,
  type RequestApiOptions,
};
