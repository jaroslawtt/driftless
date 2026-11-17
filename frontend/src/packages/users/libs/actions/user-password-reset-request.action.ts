"use server";
import {
  ApiPath,
  AuthApiPath,
  AuthMessage,
  type PasswordResetRequestDto,
  passwordResetRequestResponseValidationSchema,
  passwordResetRequestValidationSchema,
} from "@shared/index";
import { getForwardedClientHeaders } from "../helpers/helpers";
import { GENERIC_ERROR_MESSAGE, requestApi } from "~/libs/packages/api/api";
import { type ActionResult } from "~/libs/types/types";

// Asks the backend to mail a reset link (ADR-0024, decision 5). The answer is
// the same whether the address has an account or not, and so is this
// result: the page shows one sentence for every address. A 429 (too many
// requests from this client address) comes back as an error with the
// backend's message; so does anything else that is not the 202.
const userPasswordResetRequestAction = async (
  payload: PasswordResetRequestDto,
): Promise<ActionResult<{ message: string }>> => {
  const parsed = passwordResetRequestValidationSchema.safeParse(payload);

  if (!parsed.success) {
    return { status: "error", message: GENERIC_ERROR_MESSAGE };
  }

  const result = await requestApi(
    `${ApiPath.AUTH}${AuthApiPath.PASSWORD_RESET_REQUEST}`,
    {
      method: "POST",
      headers: await getForwardedClientHeaders(),
      body: parsed.data,
    },
  );

  if (result.status === "error") {
    return {
      status: "error",
      message:
        result.statusCode === 429
          ? AuthMessage.RATE_LIMITED
          : GENERIC_ERROR_MESSAGE,
    };
  }

  if (
    result.statusCode !== 202 ||
    !passwordResetRequestResponseValidationSchema.safeParse(result.data).success
  ) {
    return { status: "error", message: GENERIC_ERROR_MESSAGE };
  }

  return {
    status: "success",
    data: { message: AuthMessage.PASSWORD_RESET_REQUESTED },
  };
};

export { userPasswordResetRequestAction };
