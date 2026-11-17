"use server";
import {
  ApiPath,
  AuthApiPath,
  authSessionResponseValidationSchema,
  type UserSignInRequestDto,
  type UserSignInResponseDto,
} from "@shared/index";
import { getForwardedClientHeaders } from "../helpers/helpers";
import { GENERIC_ERROR_MESSAGE, requestApi } from "~/libs/packages/api/api";
import { startSession } from "~/libs/packages/session/session";
import { type ActionResult } from "~/libs/types/types";

const SIGN_IN_SUCCESS_MESSAGE = "Signed in successfully";

// The backend answers with the user and the session token. Whatever a server
// action returns is serialized to the browser, so the answer is checked
// against the shared schema and narrowed to the client DTO here: the token
// goes into the httpOnly session cookie through the session package and
// stays on the Next server (ADR-0005). The cookie is set only for an answer
// that passed the schema. An answer of another shape is reported
// as the generic error, never passed on. A 401 (unknown email or wrong
// password, one message for both) arrives as an error result with the
// backend's message.
const userSignInAction = async (
  payload: UserSignInRequestDto,
): Promise<ActionResult<UserSignInResponseDto>> => {
  const result = await requestApi(`${ApiPath.AUTH}${AuthApiPath.SIGN_IN}`, {
    method: "POST",
    headers: await getForwardedClientHeaders(),
    body: payload,
  });

  if (result.status === "error") {
    return { status: "error", message: result.message };
  }

  const response = authSessionResponseValidationSchema.safeParse(result.data);

  if (!response.success) {
    return { status: "error", message: GENERIC_ERROR_MESSAGE };
  }

  await startSession(response.data.session);

  return {
    status: "success",
    data: {
      message: SIGN_IN_SUCCESS_MESSAGE,
      userId: response.data.user.id,
      email: response.data.user.email,
    },
  };
};

export { userSignInAction };
