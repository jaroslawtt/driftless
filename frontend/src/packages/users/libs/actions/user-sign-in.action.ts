"use server";
import {
  ApiPath,
  AuthApiPath,
  type UserSignInRequestDto,
  type UserSignInResponseDto,
} from "@shared/index";
import { requestApi } from "~/libs/packages/api/api";
import { type ActionResult } from "~/libs/types/types";

const userSignInAction = async (
  payload: UserSignInRequestDto,
): Promise<ActionResult<UserSignInResponseDto>> => {
  return await requestApi<UserSignInResponseDto>(
    `${ApiPath.AUTH}${AuthApiPath.SIGN_IN}`,
    payload,
  );
};

export { userSignInAction };
