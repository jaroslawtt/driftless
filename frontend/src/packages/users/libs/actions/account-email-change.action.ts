"use server";
import {
  AccountApiPath,
  type AccountEmailChangeRequestDto,
  type AccountUserResponseDto,
  accountEmailChangeValidationSchema,
  accountUserResponseValidationSchema,
} from "@shared/index";
import { requestAccount } from "../helpers/helpers";
import { type AccountActionResult } from "../types/types";
import { GENERIC_ERROR_MESSAGE } from "~/libs/packages/api/api";

// POST /account/email (ADR-0024, decisions 3, 5 and 8): the new address and
// the current password; the answer is the account as it is now. No session
// ends. A wrong password is `wrong-password` (403), an address another
// account holds `email-taken` (409), the account's own `same-email` (422),
// 5 attempts in 15 minutes `rate-limited`.
const accountEmailChangeAction = async (
  payload: AccountEmailChangeRequestDto,
): Promise<AccountActionResult<AccountUserResponseDto>> => {
  const parsed = accountEmailChangeValidationSchema.safeParse(payload);

  if (!parsed.success) {
    return {
      status: "error",
      reason: "invalid",
      message: GENERIC_ERROR_MESSAGE,
    };
  }

  return await requestAccount({
    path: AccountApiPath.EMAIL,
    options: { method: "POST", body: parsed.data },
    response: accountUserResponseValidationSchema,
  });
};

export { accountEmailChangeAction };
