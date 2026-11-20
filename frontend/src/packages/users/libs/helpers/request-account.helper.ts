import {
  AccountErrorCode,
  ApiPath,
  GoogleSignInErrorCode,
} from "@shared/index";
import { type z } from "zod";
import { type AccountActionResult, type AccountFailure } from "../types/types";
import { AppRoute } from "~/libs/enums/enums";
import {
  GENERIC_ERROR_MESSAGE,
  type RequestApiOptions,
} from "~/libs/packages/api/api";
import { requestApiWithSession } from "~/libs/packages/session/session";

const FAILURE_BY_STATUS_CODE: Partial<Record<number, AccountFailure>> = {
  404: "not-found",
  // The only 409 without a code: an email another account holds.
  409: "email-taken",
  413: "invalid",
  422: "invalid",
  429: "rate-limited",
};

const FAILURE_BY_CODE: Partial<Record<string, AccountFailure>> = {
  [AccountErrorCode.CURRENT_SESSION]: "current-session",
  [AccountErrorCode.SAME_EMAIL]: "same-email",
  [AccountErrorCode.WRONG_PASSWORD]: "wrong-password",
  [AccountErrorCode.PASSWORD_REQUIRED]: "password-required",
  [AccountErrorCode.PASSWORD_ALREADY_SET]: "password-already-set",
  [GoogleSignInErrorCode.ALREADY_LINKED]: "already-linked",
  [GoogleSignInErrorCode.IDENTITY_TAKEN]: "identity-taken",
  [GoogleSignInErrorCode.NOT_LINKED]: "not-linked",
  [GoogleSignInErrorCode.LINK_EXPIRED]: "link-expired",
};

type Request<T> = {
  // Under /account, e.g. "/sessions".
  path: string;
  options: RequestApiOptions;
  // What the answer must be; `z.null()` for a 204.
  response: z.ZodType<T>;
};

/**
 * One call of an /account route (ADR-0024, decision 5) for the server actions
 * of the settings page. The answer is checked against the shared schema
 * before it is passed on. A 401 redirects to /session-expired with the page
 * as `next` (inside requestApiWithSession): a wrong current password is a
 * 403, never a 401. Any other failure comes back with a reason the page
 * reacts to and the backend's `{ message }` (or the generic one).
 */
const requestAccount = async <T>({
  path,
  options,
  response,
}: Request<T>): Promise<AccountActionResult<T>> => {
  const result = await requestApiWithSession(
    `${ApiPath.ACCOUNT}${path}`,
    options,
    AppRoute.SETTINGS,
  );

  if (result.status === "error") {
    const byCode =
      result.code === undefined ? undefined : FAILURE_BY_CODE[result.code];

    // A coded 409 that is not listed is not the email change's uncoded one.
    const byStatus =
      result.statusCode === null ||
      (result.statusCode === 409 && result.code !== undefined)
        ? undefined
        : FAILURE_BY_STATUS_CODE[result.statusCode];

    return {
      status: "error",
      reason:
        result.statusCode === null
          ? "unreachable"
          : (byCode ?? byStatus ?? "error"),
      message: result.message,
    };
  }

  const data = response.safeParse(result.data);

  return data.success
    ? { status: "success", data: data.data }
    : { status: "error", reason: "error", message: GENERIC_ERROR_MESSAGE };
};

export { requestAccount };
