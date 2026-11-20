"use server";
import {
  AccountApiPath,
  type AccountPasswordSetupResponseDto,
  accountPasswordSetupResponseValidationSchema,
} from "@shared/index";
import { requestAccount } from "../helpers/helpers";
import { type AccountActionResult } from "../types/types";

// POST /account/password/setup (ADR-0026, decision 5): mails a link that sets
// the first password; 202 `{ message }`. An account with a password is 409
// `password-already-set`, the address's hourly limit `rate-limited`.
const accountPasswordSetupAction = async (): Promise<
  AccountActionResult<AccountPasswordSetupResponseDto>
> => {
  return await requestAccount({
    path: AccountApiPath.PASSWORD_SETUP,
    options: { method: "POST", body: {} },
    response: accountPasswordSetupResponseValidationSchema,
  });
};

export { accountPasswordSetupAction };
