"use server";
import {
  AccountApiPath,
  type AccountSessionsRevokeOthersResponseDto,
  accountSessionsRevokeOthersResponseValidationSchema,
} from "@shared/index";
import { requestAccount } from "../helpers/helpers";
import { type AccountActionResult } from "../types/types";

// POST /account/sessions/revoke-others (ADR-0024, decisions 5 and 8): every
// session of the user but this one ends; the answer says how many.
const accountSessionsRevokeOthersAction = async (): Promise<
  AccountActionResult<AccountSessionsRevokeOthersResponseDto>
> => {
  return await requestAccount({
    path: AccountApiPath.SESSIONS_REVOKE_OTHERS,
    options: { method: "POST" },
    response: accountSessionsRevokeOthersResponseValidationSchema,
  });
};

export { accountSessionsRevokeOthersAction };
