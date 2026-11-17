"use server";
import {
  ApiPath,
  AuthApiPath,
  AuthMessage,
  type PasswordResetConfirmRequestDto,
  PasswordResetErrorCode,
  passwordResetConfirmValidationSchema,
} from "@shared/index";
import { getForwardedClientHeaders } from "../helpers/helpers";
import { GENERIC_ERROR_MESSAGE, requestApi } from "~/libs/packages/api/api";

// Why a reset was not done: the link no longer works (unknown, expired or
// used, one answer for all three), too many attempts from this client
// address, a body the schema refuses, or anything else (the backend down
// included, whose outcome the page cannot know).
type PasswordResetConfirmResult =
  | { status: "success" }
  | {
      status: "error";
      reason: "error" | "invalid" | "invalid-token" | "rate-limited";
      message: string;
    };

// Sets the new password from the link's token (ADR-0024, decisions 4 and 5).
// The token travels only in this action's body, never in a URL: the page
// read it from the link's fragment. Success signs nobody in.
const userPasswordResetConfirmAction = async (
  payload: PasswordResetConfirmRequestDto,
): Promise<PasswordResetConfirmResult> => {
  const parsed = passwordResetConfirmValidationSchema.safeParse(payload);

  if (!parsed.success) {
    return {
      status: "error",
      reason: "invalid",
      message: GENERIC_ERROR_MESSAGE,
    };
  }

  const result = await requestApi(
    `${ApiPath.AUTH}${AuthApiPath.PASSWORD_RESET_CONFIRM}`,
    {
      method: "POST",
      headers: await getForwardedClientHeaders(),
      body: parsed.data,
    },
  );

  if (result.status === "success") {
    return result.statusCode === 204
      ? { status: "success" }
      : { status: "error", reason: "error", message: GENERIC_ERROR_MESSAGE };
  }

  if (
    result.statusCode === 400 &&
    result.code === PasswordResetErrorCode.INVALID_TOKEN
  ) {
    return {
      status: "error",
      reason: "invalid-token",
      message: AuthMessage.PASSWORD_RESET_INVALID_TOKEN,
    };
  }

  if (result.statusCode === 429) {
    return {
      status: "error",
      reason: "rate-limited",
      message: AuthMessage.RATE_LIMITED,
    };
  }

  return {
    status: "error",
    reason: result.statusCode === 422 ? "invalid" : "error",
    message: GENERIC_ERROR_MESSAGE,
  };
};

export { type PasswordResetConfirmResult, userPasswordResetConfirmAction };
