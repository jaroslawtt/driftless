"use server";
import {
  AccountApiPath,
  accountGoogleDisconnectValidationSchema,
} from "@shared/index";
import { z } from "zod";
import { requestAccount } from "../helpers/helpers";
import { type AccountActionResult } from "../types/types";
import { GENERIC_ERROR_MESSAGE } from "~/libs/packages/api/api";

// POST /account/google/disconnect (ADR-0026, decision 6): 204, every other
// session of the account ended. A wrong password is `wrong-password`, an
// account with none `password-required`, no identity `not-linked`.
const accountGoogleDisconnectAction = async (
  password: string,
): Promise<AccountActionResult<null>> => {
  const parsed = accountGoogleDisconnectValidationSchema.safeParse({
    password,
  });

  if (!parsed.success) {
    return {
      status: "error",
      reason: "invalid",
      message: GENERIC_ERROR_MESSAGE,
    };
  }

  return await requestAccount({
    path: AccountApiPath.GOOGLE_DISCONNECT,
    options: { method: "POST", body: parsed.data },
    response: z.null(),
  });
};

export { accountGoogleDisconnectAction };
