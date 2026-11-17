"use server";
import { AccountApiPath } from "@shared/index";
import { z } from "zod";
import { requestAccount } from "../helpers/helpers";
import { type AccountActionResult } from "../types/types";
import { GENERIC_ERROR_MESSAGE } from "~/libs/packages/api/api";

// The backend's ids are UUIDs; anything else cannot name a session.
const idSchema = z.guid();

// DELETE /account/sessions/:sessionId (ADR-0024, decisions 5 and 8): 204,
// the session ended and its open documents closed. `not-found` for one that
// is gone, `current-session` for this one (Sign out ends it).
const accountSessionRevokeAction = async (
  sessionId: string,
): Promise<AccountActionResult<null>> => {
  const id = idSchema.safeParse(sessionId);

  if (!id.success) {
    return {
      status: "error",
      reason: "invalid",
      message: GENERIC_ERROR_MESSAGE,
    };
  }

  return await requestAccount({
    path: AccountApiPath.SESSION.replace(
      ":sessionId",
      encodeURIComponent(id.data),
    ),
    options: { method: "DELETE" },
    response: z.null(),
  });
};

export { accountSessionRevokeAction };
