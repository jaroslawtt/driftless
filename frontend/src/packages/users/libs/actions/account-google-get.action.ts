"use server";
import {
  AccountApiPath,
  type AccountGoogleResponseDto,
  accountGoogleResponseValidationSchema,
} from "@shared/index";
import { requestAccount } from "../helpers/helpers";
import { type AccountActionResult } from "../types/types";

// GET /account/google (ADR-0026, decision 5): the Google identity of the
// account, if any, and whether it has a password. 404 with Google off.
const accountGoogleGetAction = async (): Promise<
  AccountActionResult<AccountGoogleResponseDto>
> => {
  return await requestAccount({
    path: AccountApiPath.GOOGLE,
    options: { method: "GET" },
    response: accountGoogleResponseValidationSchema,
  });
};

export { accountGoogleGetAction };
