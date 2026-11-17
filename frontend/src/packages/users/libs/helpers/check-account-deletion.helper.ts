import {
  ApiPath,
  AuthApiPath,
  authMeResponseValidationSchema,
} from "@shared/index";
import { type AccountDeletionStatus } from "../types/types";
import {
  closeDeletedSession,
  requestApiWithSessionOrUnauthorized,
} from "~/libs/packages/session/session";

/**
 * Whether the account of the session cookie still exists, after a deletion
 * whose outcome is unknown (ADR-0024, decision 12): GET /auth/me with the
 * same cookie and no redirect (requestApiWithSession would delete the cookie
 * and leave for /session-expired on a 401). A 401, or no cookie left (an
 * earlier answer deleted it), is `deleted` and the session cookies go; a 200
 * is `exists`; anything else, a failure included, is `unknown`. A 401 says
 * the session is gone, not only the account: a session that ended another
 * way in the same moment reads as deleted too (accepted by the ADR).
 */
const checkAccountDeletion = async (): Promise<AccountDeletionStatus> => {
  try {
    const result = await requestApiWithSessionOrUnauthorized(
      `${ApiPath.AUTH}${AuthApiPath.ME}`,
      { method: "GET" },
    );

    if (result.status === "unauthorized") {
      await closeDeletedSession();

      return { status: "deleted" };
    }

    if (
      result.status === "success" &&
      authMeResponseValidationSchema.safeParse(result.data).success
    ) {
      return { status: "exists" };
    }

    return { status: "unknown" };
  } catch {
    return { status: "unknown" };
  }
};

export { checkAccountDeletion };
