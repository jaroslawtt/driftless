import { SpaceErrorCode } from "@shared/index";
import { z } from "zod";
import { type SpacesActionResult, type SpacesFailure } from "../types/types";
import {
  GENERIC_ERROR_MESSAGE,
  type RequestApiOptions,
} from "~/libs/packages/api/api";
import { requestApiWithSession } from "~/libs/packages/session/session";

const idSchema = z.guid();

const FAILURE_BY_STATUS_CODE: Partial<Record<number, SpacesFailure>> = {
  403: "forbidden",
  404: "not-found",
  413: "invalid",
  422: "invalid",
};

// A 409 carries the machine-readable `code` of ADR-0020, decision 6.
const FAILURE_BY_CODE: Partial<Record<string, SpacesFailure>> = {
  [SpaceErrorCode.DOCUMENT_IN_TRASH]: "document-in-trash",
  [SpaceErrorCode.DOCUMENT_LIMIT]: "document-limit",
  [SpaceErrorCode.FOLDER_LIMIT]: "folder-limit",
  [SpaceErrorCode.MEMBER_LIMIT]: "member-limit",
  [SpaceErrorCode.SPACE_LIMIT]: "space-limit",
  [SpaceErrorCode.SPACE_NOT_EMPTY]: "space-not-empty",
};

type Request<T> = {
  path: string;
  // Every id that went into `path` or the body: all must be UUIDs, else
  // nothing is sent.
  ids: readonly unknown[];
  options: RequestApiOptions;
  // What the answer must be; `z.null()` for a 204.
  response: z.ZodType<T>;
  // The page the call comes from: a 401 returns there after sign-in.
  next: unknown;
};

/**
 * One call of a space, folder or move route (ADR-0020) for the server actions
 * around it. The ids are checked before anything is sent and the answer
 * against the shared schema before it is passed on. A 401 redirects to
 * /session-expired (inside requestApiWithSession). Any other failure comes
 * back with a reason the screen reacts to and the backend's `{ message }`
 * (or the generic one); a call that never reached the backend is
 * `unreachable`.
 */
const requestSpaces = async <T>({
  path,
  ids,
  options,
  response,
  next,
}: Request<T>): Promise<SpacesActionResult<T>> => {
  if (!ids.every((id) => idSchema.safeParse(id).success)) {
    return {
      status: "error",
      reason: "invalid",
      message: GENERIC_ERROR_MESSAGE,
    };
  }

  const result = await requestApiWithSession(
    path,
    options,
    typeof next === "string" ? next : undefined,
  );

  if (result.status === "error") {
    const codeFailure =
      result.code === undefined ? undefined : FAILURE_BY_CODE[result.code];
    const reason =
      codeFailure ??
      (result.statusCode === null
        ? "unreachable"
        : (FAILURE_BY_STATUS_CODE[result.statusCode] ?? "error"));

    return { status: "error", reason, message: result.message };
  }

  const data = response.safeParse(result.data);

  return data.success
    ? { status: "success", data: data.data }
    : { status: "error", reason: "error", message: GENERIC_ERROR_MESSAGE };
};

export { requestSpaces };
