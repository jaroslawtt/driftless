"use server";
import {
  ApiPath,
  AuthApiPath,
  authSessionResponseValidationSchema,
  type UserSignUpRequestDto,
  type UserSignUpResponseDto,
} from "@shared/index";
import { isActionError } from "~/libs/helpers/helpers";
import { GENERIC_ERROR_MESSAGE, requestApi } from "~/libs/packages/api/api";
import { type ActionResult } from "~/libs/types/types";

const SIGN_UP_SUCCESS_MESSAGE = "Account created successfully";

// The backend answers with the user and the session token. Whatever a server
// action returns is serialized to the browser, so the answer is checked
// against the shared schema and narrowed to the client DTO here: the token
// stays on the Next server (ADR-0005). An answer of another shape is reported
// as the generic error, never passed on.
const userSignUpAction = async (
  payload: UserSignUpRequestDto,
): Promise<ActionResult<UserSignUpResponseDto>> => {
  const result = await requestApi<unknown>(
    `${ApiPath.AUTH}${AuthApiPath.SIGN_UP}`,
    payload,
  );

  if (isActionError(result)) {
    return result;
  }

  const response = authSessionResponseValidationSchema.safeParse(result.data);

  if (!response.success) {
    return { status: "error", message: GENERIC_ERROR_MESSAGE };
  }

  return {
    status: "success",
    data: {
      message: SIGN_UP_SUCCESS_MESSAGE,
      email: response.data.user.email,
    },
  };
};

export { userSignUpAction };
