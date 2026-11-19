"use server";
import {
  ApiPath,
  AuthApiPath,
  authSessionResponseValidationSchema,
  GoogleSignInErrorCode,
  googleLinkRequestValidationSchema,
} from "@shared/index";
import { cookies } from "next/headers";
import { GoogleSignInStatus } from "../constants/constants";
import { getSignInStatusPath } from "../helpers/helpers";
import {
  deleteGoogleLinkCookie,
  readGoogleLinkCookie,
} from "../helpers/helpers";
import { type GoogleLinkResult } from "../types/types";
import { GENERIC_ERROR_MESSAGE, requestApi } from "~/libs/packages/api/api";
import { startSession } from "~/libs/packages/session/session";
import { getForwardedClientHeaders } from "~/packages/users/api/api";

const HTTP_UNAUTHORIZED = 401;
const HTTP_NOT_FOUND = 404;
const HTTP_CONFLICT = 409;
const HTTP_UNPROCESSABLE = 422;
const HTTP_TOO_MANY_REQUESTS = 429;

const WRONG_PASSWORD_MESSAGE = "That password isn't right. Try again.";
const RATE_LIMITED_MESSAGE = "Too many attempts. Try again later.";

const getConflictStatus = (code: string | undefined): string => {
  switch (code) {
    case GoogleSignInErrorCode.ALREADY_LINKED: {
      return GoogleSignInStatus.ALREADY_LINKED;
    }

    case GoogleSignInErrorCode.IDENTITY_TAKEN: {
      return GoogleSignInStatus.IDENTITY_TAKEN;
    }

    case GoogleSignInErrorCode.ACCOUNT_CHANGED: {
      return GoogleSignInStatus.LINK_EXPIRED;
    }

    default: {
      return GoogleSignInStatus.FAILED;
    }
  }
};

/**
 * The link screen's submit (ADR-0026, decision 11): the pending link's token
 * is read from the httpOnly `google-link` cookie here, never from the browser,
 * and goes with the typed password to `POST /auth/google/link`. A session is
 * opened by the session package. A wrong password, 429, 422 and a failure to
 * reach the backend stay on the screen (the link is not spent); a 404 and
 * every 409 spent it, so the cookie goes and the answer is a `/sign-in`
 * status.
 */
const googleLinkAction = async (
  password: string,
  next: null | string,
): Promise<GoogleLinkResult> => {
  const cookieStore = await cookies();
  const link = readGoogleLinkCookie(cookieStore);

  if (link === null) {
    return {
      status: "redirect",
      path: getSignInStatusPath(GoogleSignInStatus.LINK_EXPIRED, next),
    };
  }

  const body = googleLinkRequestValidationSchema.safeParse({
    linkToken: link.linkToken,
    password,
  });

  if (!body.success) {
    return { status: "error", message: WRONG_PASSWORD_MESSAGE };
  }

  const result = await requestApi(`${ApiPath.AUTH}${AuthApiPath.GOOGLE_LINK}`, {
    method: "POST",
    headers: await getForwardedClientHeaders(),
    body: body.data,
  });

  if (result.status === "success") {
    const session = authSessionResponseValidationSchema.safeParse(result.data);

    if (!session.success) {
      return { status: "error", message: GENERIC_ERROR_MESSAGE };
    }

    await startSession(session.data.session);
    deleteGoogleLinkCookie(cookieStore);

    return { status: "success" };
  }

  switch (result.statusCode) {
    case HTTP_UNAUTHORIZED: {
      return { status: "error", message: WRONG_PASSWORD_MESSAGE };
    }

    case HTTP_UNPROCESSABLE: {
      return { status: "error", message: WRONG_PASSWORD_MESSAGE };
    }

    case HTTP_TOO_MANY_REQUESTS: {
      return { status: "error", message: RATE_LIMITED_MESSAGE };
    }

    case HTTP_NOT_FOUND: {
      deleteGoogleLinkCookie(cookieStore);

      return {
        status: "redirect",
        path: getSignInStatusPath(GoogleSignInStatus.LINK_EXPIRED, next),
      };
    }

    case HTTP_CONFLICT: {
      deleteGoogleLinkCookie(cookieStore);

      return {
        status: "redirect",
        path: getSignInStatusPath(getConflictStatus(result.code), next),
      };
    }

    default: {
      return { status: "error", message: GENERIC_ERROR_MESSAGE };
    }
  }
};

export { googleLinkAction };
