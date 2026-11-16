import { type z } from "zod";
import {
  type NotificationsActionResult,
  type NotificationsFailure,
} from "../types/types";
import {
  GENERIC_ERROR_MESSAGE,
  type RequestApiOptions,
} from "~/libs/packages/api/api";
import { requestApiWithSession } from "~/libs/packages/session/session";

const FAILURE_BY_STATUS_CODE: Partial<Record<number, NotificationsFailure>> = {
  404: "not-found",
  413: "invalid",
  422: "invalid",
  429: "rate-limited",
};

type Request<T> = {
  path: string;
  options: RequestApiOptions;
  // What the answer must be; `z.null()` for a 204.
  response: z.ZodType<T>;
};

/**
 * One call of a /notifications route (ADR-0021) for the server actions around
 * it. The answer is checked against the shared schema before it is passed
 * on. A 401 redirects to /session-expired (inside requestApiWithSession).
 * Any other failure comes back with a reason the centre reacts to and the
 * backend's `{ message }` (or the generic one).
 */
const requestNotifications = async <T>({
  path,
  options,
  response,
}: Request<T>): Promise<NotificationsActionResult<T>> => {
  const result = await requestApiWithSession(path, options);

  if (result.status === "error") {
    return {
      status: "error",
      reason:
        result.statusCode === null
          ? "unreachable"
          : (FAILURE_BY_STATUS_CODE[result.statusCode] ?? "error"),
      message: result.message,
    };
  }

  const data = response.safeParse(result.data);

  return data.success
    ? { status: "success", data: data.data }
    : { status: "error", reason: "error", message: GENERIC_ERROR_MESSAGE };
};

export { requestNotifications };
