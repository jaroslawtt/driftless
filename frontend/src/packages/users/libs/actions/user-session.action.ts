"use server";
import {
  ApiPath,
  AuthApiPath,
  authMeResponseValidationSchema,
} from "@shared/index";
import { requestApiWithSessionOrUnauthorized } from "~/libs/packages/session/session";
import { type SessionUserResult } from "~/libs/types/types";

const UNAVAILABLE = { status: "unavailable" } as const;

// Who the session cookie belongs to, for Sign out (ADR-0014, decision 7):
// the page in the browser may have been drawn for another user than the
// one signed in now (another tab signed in since), and Sign out must delete
// the local copies of the session's user, the one it signs out. GET
// /auth/me with the cookie; only the id and the email go back, never the
// token. It never redirects — no cookie and a 401 are `unavailable`, like
// any failure (the backend down, an answer off the schema) — so the page
// falls back to the user it knows and signs out as before.
const userSessionAction = async (): Promise<SessionUserResult> => {
  try {
    const result = await requestApiWithSessionOrUnauthorized(
      `${ApiPath.AUTH}${AuthApiPath.ME}`,
      { method: "GET" },
    );

    if (result.status !== "success") {
      return UNAVAILABLE;
    }

    const response = authMeResponseValidationSchema.safeParse(result.data);

    if (!response.success) {
      return UNAVAILABLE;
    }

    return {
      status: "success",
      userId: response.data.user.id,
      email: response.data.user.email,
    };
  } catch {
    return UNAVAILABLE;
  }
};

export { userSessionAction };
