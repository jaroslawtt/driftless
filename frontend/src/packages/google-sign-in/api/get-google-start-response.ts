import {
  ApiPath,
  AuthApiPath,
  googleAuthorizationResponseValidationSchema,
} from "@shared/index";
import { cookies } from "next/headers";
import {
  GoogleFlowIntent,
  GoogleSignInStatus,
} from "../libs/constants/constants";
import {
  getSignInStatusPath,
  redirectTo,
  setGoogleFlowCookie,
} from "../libs/helpers/helpers";
import { getSafeNextPath } from "~/libs/helpers/helpers";
import { requestApi } from "~/libs/packages/api/api";
import { getForwardedClientHeaders } from "~/packages/users/api/api";

const HTTP_NOT_FOUND = 404;
const HTTP_BAD_GATEWAY = 502;

/**
 * `GET /api/auth/google/start?next=` (ADR-0026, decision 11): asks the backend
 * for the authorization address, keeps state, nonce and the PKCE verifier in
 * the `google-oauth` cookie and sends the browser to Google. The browser never
 * talks to the backend. Only `next` is read from the query, and only through
 * `getSafeNextPath`; any `intent` is a plain sign-in until the settings'
 * "Connect Google" (ticket google-sign-in/06). Google off (404) is the
 * `google-unavailable` status.
 */
const getGoogleStartResponse = async (request: Request): Promise<Response> => {
  const next = getSafeNextPath(new URL(request.url).searchParams.get("next"));
  const result = await requestApi(
    `${ApiPath.AUTH}${AuthApiPath.GOOGLE_AUTHORIZATION}`,
    {
      method: "POST",
      headers: await getForwardedClientHeaders(),
      body: {},
    },
  );

  if (result.status === "error") {
    return redirectTo(
      getSignInStatusPath(
        result.statusCode === HTTP_NOT_FOUND ||
          result.statusCode === HTTP_BAD_GATEWAY
          ? GoogleSignInStatus.UNAVAILABLE
          : GoogleSignInStatus.FAILED,
        next,
      ),
    );
  }

  const response = googleAuthorizationResponseValidationSchema.safeParse(
    result.data,
  );

  if (!response.success) {
    return redirectTo(getSignInStatusPath(GoogleSignInStatus.FAILED, next));
  }

  setGoogleFlowCookie(await cookies(), {
    state: response.data.state,
    nonce: response.data.nonce,
    codeVerifier: response.data.codeVerifier,
    next,
    intent: GoogleFlowIntent.SIGN_IN,
  });

  return redirectTo(response.data.url);
};

export { getGoogleStartResponse };
