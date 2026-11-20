"use server";
import {
  AccountApiPath,
  type AccountGoogleLinkResponseDto,
  accountGoogleLinkRequestValidationSchema,
  accountGoogleLinkResponseValidationSchema,
} from "@shared/index";
import { cookies } from "next/headers";
import { requestAccount } from "../helpers/helpers";
import { type AccountActionResult } from "../types/types";
import { GENERIC_ERROR_MESSAGE } from "~/libs/packages/api/api";
import {
  deleteGoogleLinkCookie,
  readGoogleLinkCookie,
} from "~/packages/google-sign-in/libs/helpers/helpers";

// POST /account/google (ADR-0026, decisions 5 and 11): the pending link's
// token is read from the httpOnly `google-link` cookie here, never from the
// browser, and goes with the typed password. The success and every refusal
// that spent the link (409 `already-linked` / `identity-taken`, 404
// `link-expired`) delete the cookie; a wrong password, 429, 422 and an
// unreachable backend leave it, so the password can be typed again.
const accountGoogleLinkAction = async (
  password: string,
): Promise<AccountActionResult<AccountGoogleLinkResponseDto>> => {
  const cookieStore = await cookies();
  const link = readGoogleLinkCookie(cookieStore);

  if (link === null) {
    return {
      status: "error",
      reason: "link-expired",
      message: GENERIC_ERROR_MESSAGE,
    };
  }

  const parsed = accountGoogleLinkRequestValidationSchema.safeParse({
    linkToken: link.linkToken,
    password,
  });

  if (!parsed.success) {
    return {
      status: "error",
      reason: "invalid",
      message: GENERIC_ERROR_MESSAGE,
    };
  }

  const result = await requestAccount({
    path: AccountApiPath.GOOGLE,
    options: { method: "POST", body: parsed.data },
    response: accountGoogleLinkResponseValidationSchema,
  });

  if (
    result.status === "success" ||
    result.reason === "already-linked" ||
    result.reason === "identity-taken" ||
    result.reason === "link-expired"
  ) {
    deleteGoogleLinkCookie(cookieStore);
  }

  return result;
};

export { accountGoogleLinkAction };
