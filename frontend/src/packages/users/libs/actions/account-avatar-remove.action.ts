"use server";
import { AccountApiPath } from "@shared/index";
import { z } from "zod";
import { requestAccount } from "../helpers/helpers";
import { type AccountActionResult } from "../types/types";

// DELETE /account/avatar (ADR-0024, decision 9): 204, the picture and its
// file gone, also when there was none.
const accountAvatarRemoveAction = async (): Promise<
  AccountActionResult<null>
> => {
  return await requestAccount({
    path: AccountApiPath.AVATAR,
    options: { method: "DELETE" },
    response: z.null(),
  });
};

export { accountAvatarRemoveAction };
