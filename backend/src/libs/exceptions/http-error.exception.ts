import { type ContentfulStatusCode } from "hono/utils/http-status";
import { type HttpCode } from "~/libs/enums/enums";

type Constructor = {
  cause?: unknown;
  message: string;
  // Only codes that carry a body: the answer is `{ message }`, so 204 is out.
  status: Extract<
    (typeof HttpCode)[keyof typeof HttpCode],
    ContentfulStatusCode
  >;
};

// An error a service throws when the client should see it: the server
// application answers with `status` and `{ message }`. Any other error that
// escapes a handler stays a plain 500 without details.
class HttpError extends Error {
  public readonly status: Constructor["status"];

  public constructor({ cause, message, status }: Constructor) {
    super(message, { cause });
    this.name = "HttpError";
    this.status = status;
  }
}

export { HttpError };
