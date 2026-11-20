import {
  ApiPath,
  AuthApiPath,
  googleAuthorizationResponseValidationSchema,
} from "@shared/index";
import { cookies } from "next/headers";
import {
  GOOGLE_INTENT_PARAMETER,
  GoogleFlowIntent,
  GoogleSettingsStatus,
  GoogleSignInStatus,
} from "../libs/constants/constants";
import {
  getSettingsStatusPath,
  getSignInStatusPath,
  redirectTo,
  setGoogleFlowCookie,
} from "../libs/helpers/helpers";
import { AppRoute } from "~/libs/enums/enums";
import { getPathWithNext, getSafeNextPath } from "~/libs/helpers/helpers";
import { requestApi } from "~/libs/packages/api/api";
import { hasSession } from "~/libs/packages/session/session";
import { getForwardedClientHeaders } from "~/packages/users/api/api";

const HTTP_NOT_FOUND = 404;
const HTTP_BAD_GATEWAY = 502;

/**
 * `GET /api/auth/google/start?next=` (ADR-0026, decision 11): asks the backend
 * for the authorization address, keeps state, nonce and the PKCE verifier in
 * the `google-oauth` cookie and sends the browser to Google. The browser never
 * talks to the backend. Only `next` is read from the query, and only through
 * `getSafeNextPath`, and `intent` counts only as `link` (the settings'
 * "Connect Google"; anything else is a plain sign-in). A link without a
 * session cookie goes to sign-in with `/settings` as `next`; a link always
 * returns to `/settings`, whatever `next` says. Google off (404) is the
 * `google-unavailable` status of the page the flow belongs to.
 */
const getGoogleStartResponse = async (request: Request): Promise<Response> => {
  const parameters = new URL(request.url).searchParams;
  const isLink =
    parameters.get(GOOGLE_INTENT_PARAMETER) === GoogleFlowIntent.LINK;

  if (isLink && !(await hasSession())) {
    return redirectTo(getPathWithNext(AppRoute.SIGN_IN, AppRoute.SETTINGS));
  }

  const next = isLink ? null : getSafeNextPath(parameters.get("next"));
  const getFailurePath = (isUnavailable: boolean): string => {
    if (isLink) {
      return getSettingsStatusPath(
        isUnavailable
          ? GoogleSettingsStatus.UNAVAILABLE
          : GoogleSettingsStatus.FAILED,
      );
    }

    return getSignInStatusPath(
      isUnavailable
        ? GoogleSignInStatus.UNAVAILABLE
        : GoogleSignInStatus.FAILED,
      next,
    );
  };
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
      getFailurePath(
        result.statusCode === HTTP_NOT_FOUND ||
          result.statusCode === HTTP_BAD_GATEWAY,
      ),
    );
  }

  const response = googleAuthorizationResponseValidationSchema.safeParse(
    result.data,
  );

  if (!response.success) {
    return redirectTo(getFailurePath(false));
  }

  setGoogleFlowCookie(await cookies(), {
    state: response.data.state,
    nonce: response.data.nonce,
    codeVerifier: response.data.codeVerifier,
    next,
    intent: isLink ? GoogleFlowIntent.LINK : GoogleFlowIntent.SIGN_IN,
  });

  return redirectTo(response.data.url);
};

export { getGoogleStartResponse };
