"use server";
import {
  AccountApiPath,
  AccountErrorCode,
  type AccountDeleteRequestDto,
  ApiPath,
  AuthApiPath,
  accountDeleteValidationSchema,
  authMeResponseValidationSchema,
} from "@shared/index";
import { checkAccountDeletion } from "../helpers/helpers";
import {
  type AccountDeletionRefusal,
  type AccountDeletionResult,
} from "../types/types";
import { AppRoute } from "~/libs/enums/enums";
import { GENERIC_ERROR_MESSAGE } from "~/libs/packages/api/api";
import {
  closeDeletedSession,
  requestApiWithSession,
  requestApiWithSessionOrUnauthorized,
} from "~/libs/packages/session/session";

const HTTP_CONFLICT = 409;
const HTTP_FORBIDDEN = 403;
const HTTP_CONTENT_TOO_LARGE = 413;
const HTTP_UNPROCESSABLE_ENTITY = 422;
const HTTP_TOO_MANY_REQUESTS = 429;

const refused = (
  reason: AccountDeletionRefusal,
  message = GENERIC_ERROR_MESSAGE,
): AccountDeletionResult => {
  return { status: "refused", reason, message };
};

// The refusals the backend answers before it writes anything (ADR-0024,
// decision 5); any other answer leaves the outcome unknown.
const getRefusal = ({
  code,
  statusCode,
}: {
  code: string | undefined;
  statusCode: number;
}): AccountDeletionRefusal | null => {
  if (statusCode === HTTP_FORBIDDEN) {
    return code === AccountErrorCode.WRONG_PASSWORD ? "wrong-password" : null;
  }

  // An account with no password (ADR-0026, decision 5): nothing was written.
  if (statusCode === HTTP_CONFLICT) {
    return code === AccountErrorCode.PASSWORD_REQUIRED
      ? "password-required"
      : null;
  }

  if (statusCode === HTTP_UNPROCESSABLE_ENTITY) {
    return code === AccountErrorCode.EMAIL_MISMATCH
      ? "email-mismatch"
      : "invalid";
  }

  if (statusCode === HTTP_CONTENT_TOO_LARGE) {
    return "invalid";
  }

  if (statusCode === HTTP_TOO_MANY_REQUESTS) {
    return "rate-limited";
  }

  return null;
};

/**
 * POST /account/delete (ADR-0024, decisions 11 and 12) on behalf of the page's
 * user. First GET /auth/me with the same cookie: a session of another user
 * (someone signed in as another user in this browser since the page was
 * drawn) is `session-changed` and nothing is sent, since the browser's data
 * the page would erase afterwards is the page's user's. A 401 of that check
 * goes to /session-expired as for the other account routes; a 401 of the
 * delete itself does not (ticket account/09): the backend answers it to a
 * deletion that ran while another deletion of the account committed, so it
 * is read as an unknown outcome below, whose GET /auth/me says `deleted`.
 *
 * A 204 deletes the session cookies and answers `deleted`; a 403
 * `wrong-password`, a 422 (`email-mismatch` or the schema's) and a 429 are
 * `refused`, nothing deleted. Any other outcome (no answer, a 5xx) is
 * unknown: GET /auth/me again (checkAccountDeletion), whose 401 is `deleted`,
 * 200 `refused` with `not-deleted`, and no answer `unknown`. The browser
 * erases its data only for `deleted`.
 */
const accountDeleteAction = async (
  payload: AccountDeleteRequestDto,
  expectedUserId: string,
): Promise<AccountDeletionResult> => {
  const parsed = accountDeleteValidationSchema.safeParse(payload);

  if (!parsed.success) {
    return refused("invalid");
  }

  const me = await requestApiWithSession(
    `${ApiPath.AUTH}${AuthApiPath.ME}`,
    { method: "GET" },
    AppRoute.SETTINGS,
  );

  if (me.status === "error") {
    return refused("not-sent", me.message);
  }

  const session = authMeResponseValidationSchema.safeParse(me.data);

  if (!session.success) {
    return refused("not-sent");
  }

  if (session.data.user.id !== expectedUserId) {
    return refused("session-changed");
  }

  const result = await requestApiWithSessionOrUnauthorized(
    `${ApiPath.ACCOUNT}${AccountApiPath.DELETE}`,
    { method: "POST", body: parsed.data },
  );

  if (result.status === "success") {
    await closeDeletedSession();

    return { status: "deleted" };
  }

  if (result.status === "error" && result.statusCode !== null) {
    const refusal = getRefusal({
      code: result.code,
      statusCode: result.statusCode,
    });

    if (refusal !== null) {
      return refused(refusal, result.message);
    }
  }

  const status = await checkAccountDeletion();

  switch (status.status) {
    case "deleted": {
      return { status: "deleted" };
    }
    case "exists": {
      return refused("not-deleted");
    }
    case "unknown": {
      return { status: "unknown" };
    }
    default: {
      const exhaustive: never = status;

      return exhaustive;
    }
  }
};

export { accountDeleteAction };
