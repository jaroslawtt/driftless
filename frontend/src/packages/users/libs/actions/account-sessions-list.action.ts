"use server";
import {
  AccountApiPath,
  type AccountSessionsResponseDto,
  accountSessionsResponseValidationSchema,
} from "@shared/index";
import { requestAccount } from "../helpers/helpers";
import { type AccountActionResult } from "../types/types";

// GET /account/sessions (ADR-0024, decision 6): the user's unexpired
// sessions, this one first, never a token or its hash.
const accountSessionsListAction = async (): Promise<
  AccountActionResult<AccountSessionsResponseDto>
> => {
  return await requestAccount({
    path: AccountApiPath.SESSIONS,
    options: { method: "GET" },
    response: accountSessionsResponseValidationSchema,
  });
};

export { accountSessionsListAction };
