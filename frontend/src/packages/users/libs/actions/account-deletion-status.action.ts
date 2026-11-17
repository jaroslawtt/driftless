"use server";
import { checkAccountDeletion } from "../helpers/helpers";
import { type AccountDeletionStatus } from "../types/types";

// "Check again" after a deletion whose outcome is unknown (ADR-0024,
// decision 12), and the page's own check when the deletion's server action
// itself got no answer: see checkAccountDeletion.
const accountDeletionStatusAction =
  async (): Promise<AccountDeletionStatus> => {
    return await checkAccountDeletion();
  };

export { accountDeletionStatusAction };
