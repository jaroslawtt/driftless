"use server";
import {
  ApiPath,
  AuthApiPath,
  type UserSignUpRequestDto,
  type UserSignUpResponseDto,
} from "@shared/index";
import { requestApi } from "~/libs/packages/api/api";
import { type ActionResult } from "~/libs/types/types";

const userSignUpAction = async (
  payload: UserSignUpRequestDto,
): Promise<ActionResult<UserSignUpResponseDto>> => {
  return await requestApi<UserSignUpResponseDto>(
    `${ApiPath.AUTH}${AuthApiPath.SIGN_UP}`,
    payload,
  );
};

export { userSignUpAction };
