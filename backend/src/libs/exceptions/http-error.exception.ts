import { type ContentfulStatusCode } from "hono/utils/http-status";
import { type HttpCode } from "~/libs/enums/enums";

type Constructor = {
  cause?: unknown;
  // Response headers the status calls for, e.g. WWW-Authenticate on a 401.
  headers?: Record<string, string>;
  message: string;
  // Only codes that carry a body: the answer is `{ message }`, so 204 is out.
  status: Extract<
    (typeof HttpCode)[keyof typeof HttpCode],
    ContentfulStatusCode
  >;
};

// An error a controller or a plugin throws when the client should see it: the
// server application answers with `status`, `headers` and `{ message }`.
// Services throw domain errors instead and know nothing about HTTP. Any other
// error that escapes a handler stays a plain 500 without details.
class HttpError extends Error {
  public readonly headers: Record<string, string>;

  public readonly status: Constructor["status"];

  public constructor({ cause, headers = {}, message, status }: Constructor) {
    super(message, { cause });
    this.name = "HttpError";
    this.headers = headers;
    this.status = status;
  }
}

export { HttpError };
