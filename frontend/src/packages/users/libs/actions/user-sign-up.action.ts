"use server";
import {
  ApiPath,
  AuthApiPath,
  type AuthSessionResponseDto,
  type UserSignUpRequestDto,
  type UserSignUpResponseDto,
} from "@shared/index";
import { isActionError } from "~/libs/helpers/helpers";
import { requestApi } from "~/libs/packages/api/api";
import { type ActionResult } from "~/libs/types/types";

const SIGN_UP_SUCCESS_MESSAGE = "Account created successfully";

// The backend answers with the user and the session token. Whatever a server
// action returns is serialized to the browser, so the answer is narrowed to
// the client DTO here and the token stays on the Next server (ADR-0005).
const userSignUpAction = async (
  payload: UserSignUpRequestDto,
): Promise<ActionResult<UserSignUpResponseDto>> => {
  const result = await requestApi<AuthSessionResponseDto>(
    `${ApiPath.AUTH}${AuthApiPath.SIGN_UP}`,
    payload,
  );

  if (isActionError(result)) {
    return result;
  }

  return {
    status: "success",
    data: { message: SIGN_UP_SUCCESS_MESSAGE, email: result.data.user.email },
  };
};

export { userSignUpAction };
