"use server";
import {
  AccountApiPath,
  type AccountProfileUpdateRequestDto,
  type AccountUserResponseDto,
  accountProfileUpdateValidationSchema,
  accountUserResponseValidationSchema,
} from "@shared/index";
import { requestAccount } from "../helpers/helpers";
import { type AccountActionResult } from "../types/types";
import { GENERIC_ERROR_MESSAGE } from "~/libs/packages/api/api";

// PATCH /account/profile (ADR-0024, decision 5): the name by the sign-up
// rules; the answer is the account as it is now. 20 changes of the name and
// the sessions in 15 minutes, then `rate-limited`.
const accountProfileUpdateAction = async (
  payload: AccountProfileUpdateRequestDto,
): Promise<AccountActionResult<AccountUserResponseDto>> => {
  const parsed = accountProfileUpdateValidationSchema.safeParse(payload);

  if (!parsed.success) {
    return {
      status: "error",
      reason: "invalid",
      message: GENERIC_ERROR_MESSAGE,
    };
  }

  return await requestAccount({
    path: AccountApiPath.PROFILE,
    options: { method: "PATCH", body: parsed.data },
    response: accountUserResponseValidationSchema,
  });
};

export { accountProfileUpdateAction };
