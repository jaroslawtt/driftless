"use server";
import {
  AccountApiPath,
  type AccountPasswordChangeRequestDto,
  accountPasswordChangeValidationSchema,
} from "@shared/index";
import { z } from "zod";
import { requestAccount } from "../helpers/helpers";
import { type AccountActionResult } from "../types/types";
import { GENERIC_ERROR_MESSAGE } from "~/libs/packages/api/api";

// POST /account/password (ADR-0024, decisions 5 and 8): 204, every other
// session of the user ended, this one kept. A wrong current password is
// `wrong-password` (403), 5 attempts in 15 minutes `rate-limited`.
const accountPasswordChangeAction = async (
  payload: AccountPasswordChangeRequestDto,
): Promise<AccountActionResult<null>> => {
  const parsed = accountPasswordChangeValidationSchema.safeParse(payload);

  if (!parsed.success) {
    return {
      status: "error",
      reason: "invalid",
      message: GENERIC_ERROR_MESSAGE,
    };
  }

  return await requestAccount({
    path: AccountApiPath.PASSWORD,
    options: { method: "POST", body: parsed.data },
    response: z.null(),
  });
};

export { accountPasswordChangeAction };
