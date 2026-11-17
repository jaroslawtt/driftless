"use server";
import {
  AccountApiPath,
  type AccountDeletionSummaryResponseDto,
  accountDeletionSummaryValidationSchema,
} from "@shared/index";
import { requestAccount } from "../helpers/helpers";
import { type AccountActionResult } from "../types/types";

// GET /account/deletion-summary (ADR-0024, decision 11): what deleting the
// account takes with it, read when the deletion dialog opens.
const accountDeletionSummaryAction = async (): Promise<
  AccountActionResult<AccountDeletionSummaryResponseDto>
> => {
  return await requestAccount({
    path: AccountApiPath.DELETION_SUMMARY,
    options: { method: "GET" },
    response: accountDeletionSummaryValidationSchema,
  });
};

export { accountDeletionSummaryAction };
