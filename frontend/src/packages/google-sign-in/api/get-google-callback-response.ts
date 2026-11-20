import {
  ApiPath,
  AuthApiPath,
  authSessionResponseValidationSchema,
  accountGooglePendingResponseValidationSchema,
  AccountApiPath,
  GoogleSignInErrorCode,
  googleLinkRequiredResponseValidationSchema,
  googleSignInRequestValidationSchema,
} from "@shared/index";
import { cookies } from "next/headers";
import {
  GoogleFlowIntent,
  GoogleSettingsStatus,
  GoogleSignInStatus,
} from "../libs/constants/constants";
import {
  deleteGoogleFlowCookie,
  getSettingsStatusPath,
  getSignInStatusPath,
  type GoogleFlow,
  isSameState,
  readGoogleFlowCookie,
  redirectTo,
  setGoogleLinkCookie,
} from "../libs/helpers/helpers";
import { AppRoute } from "~/libs/enums/enums";
import { getPathWithNext } from "~/libs/helpers/helpers";
import { requestApiStream } from "~/libs/packages/api/api";
import {
  requestApiStreamWithSession,
  startSession,
} from "~/libs/packages/session/session";
import { getForwardedClientHeaders } from "~/packages/users/api/api";

const HTTP_OK = 200;
const HTTP_CREATED = 201;
const HTTP_UNAUTHORIZED = 401;
const HTTP_CONFLICT = 409;
const HTTP_UNPROCESSABLE = 422;
const HTTP_BAD_GATEWAY = 502;
const ACCESS_DENIED = "access_denied";

type BackendAnswer = { status: number; body: unknown };

// The one parameter of this name, or null when it is missing, repeated or
// empty: a repeated `state` or `code` is refused rather than guessed at.
const getSingleParameter = (
  parameters: URLSearchParams,
  name: string,
): string | null => {
  const values = parameters.getAll(name);
  const [value] = values;

  return values.length === 1 && value !== undefined && value !== ""
    ? value
    : null;
};

// `requestApi` keeps only a refusal's message and code; the 409 `link-required`
// also carries the token, so this one reads the body itself. A backend that
// cannot be reached is null.
const postGoogleSignIn = async (
  body: unknown,
): Promise<BackendAnswer | null> => {
  try {
    const response = await requestApiStream(
      `${ApiPath.AUTH}${AuthApiPath.GOOGLE}`,
      {
        method: "POST",
        headers: {
          ...(await getForwardedClientHeaders()),
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
      },
    );
    const parsed = (await response.json().catch(() => null)) as unknown;

    return { status: response.status, body: parsed };
  } catch {
    return null;
  }
};

// The settings' link flow (ADR-0026, decision 11): the code goes to
// `POST /account/google/pending` with the session; the backend's `linkToken`
// waits in `google-link` for the password step on /settings. A session that
// ended is the page's 401 route; a backend that cannot be reached is null.
const postGooglePending = async (
  body: unknown,
): Promise<BackendAnswer | { status: "unauthorized" } | null> => {
  try {
    const response = await requestApiStreamWithSession(
      `${ApiPath.ACCOUNT}${AccountApiPath.GOOGLE_PENDING}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      },
      { isUnauthorizedPassedOn: true },
    );

    if (!(response instanceof Response)) {
      return { status: "unauthorized" };
    }

    const parsed = (await response.json().catch(() => null)) as unknown;

    // The provider's refusal (`google-rejected`) is a 401 too, and is no dead
    // session; any other 401 is.
    if (
      response.status === HTTP_UNAUTHORIZED &&
      getCode(parsed) !== GoogleSignInErrorCode.GOOGLE_REJECTED
    ) {
      return { status: "unauthorized" };
    }

    return { status: response.status, body: parsed };
  } catch {
    return null;
  }
};

const getCode = (body: unknown): unknown => {
  return typeof body === "object" && body !== null && "code" in body
    ? body.code
    : null;
};

const finishLink = async (
  answer: BackendAnswer | { status: "unauthorized" } | null,
): Promise<Response> => {
  if (answer === null) {
    return redirectTo(getSettingsStatusPath(GoogleSettingsStatus.FAILED));
  }

  if (answer.status === "unauthorized") {
    return redirectTo(
      getPathWithNext(AppRoute.SESSION_EXPIRED, AppRoute.SETTINGS),
    );
  }

  const code = getCode(answer.body);

  if (answer.status === HTTP_OK) {
    const pending = accountGooglePendingResponseValidationSchema.safeParse(
      answer.body,
    );

    if (!pending.success) {
      return redirectTo(getSettingsStatusPath(GoogleSettingsStatus.FAILED));
    }

    setGoogleLinkCookie(await cookies(), {
      linkToken: pending.data.linkToken,
      email: pending.data.email,
    });

    return redirectTo(getSettingsStatusPath(GoogleSettingsStatus.CONFIRM));
  }

  if (answer.status === HTTP_CONFLICT) {
    if (code === GoogleSignInErrorCode.ALREADY_LINKED) {
      return redirectTo(
        getSettingsStatusPath(GoogleSettingsStatus.ALREADY_LINKED),
      );
    }

    if (code === GoogleSignInErrorCode.IDENTITY_TAKEN) {
      return redirectTo(
        getSettingsStatusPath(GoogleSettingsStatus.IDENTITY_TAKEN),
      );
    }
  }

  if (
    answer.status === HTTP_UNPROCESSABLE &&
    code === GoogleSignInErrorCode.EMAIL_UNVERIFIED
  ) {
    return redirectTo(
      getSettingsStatusPath(GoogleSettingsStatus.EMAIL_UNVERIFIED),
    );
  }

  if (
    answer.status === HTTP_BAD_GATEWAY &&
    code === GoogleSignInErrorCode.GOOGLE_UNAVAILABLE
  ) {
    return redirectTo(getSettingsStatusPath(GoogleSettingsStatus.UNAVAILABLE));
  }

  return redirectTo(getSettingsStatusPath(GoogleSettingsStatus.FAILED));
};

const finishSignIn = async (
  answer: BackendAnswer,
  flow: GoogleFlow,
): Promise<Response> => {
  const failed = redirectTo(
    getSignInStatusPath(GoogleSignInStatus.FAILED, flow.next),
  );

  if (answer.status === HTTP_OK || answer.status === HTTP_CREATED) {
    const session = authSessionResponseValidationSchema.safeParse(answer.body);

    if (!session.success) {
      return failed;
    }

    // The session package is the only writer of the `session` cookie.
    await startSession(session.data.session);

    return redirectTo(getPathWithNext(AppRoute.AUTH_COMPLETE, flow.next));
  }

  const code = getCode(answer.body);

  if (answer.status === HTTP_CONFLICT) {
    if (code === GoogleSignInErrorCode.LINK_REQUIRED) {
      const link = googleLinkRequiredResponseValidationSchema.safeParse(
        answer.body,
      );

      if (!link.success) {
        return failed;
      }

      setGoogleLinkCookie(await cookies(), {
        linkToken: link.data.linkToken,
        email: link.data.email,
      });

      return redirectTo(
        getPathWithNext(AppRoute.SIGN_IN_LINK_GOOGLE, flow.next),
      );
    }

    if (code === GoogleSignInErrorCode.ALREADY_LINKED) {
      return redirectTo(
        getSignInStatusPath(GoogleSignInStatus.ALREADY_LINKED, flow.next),
      );
    }
  }

  if (
    answer.status === HTTP_UNPROCESSABLE &&
    code === GoogleSignInErrorCode.EMAIL_UNVERIFIED
  ) {
    return redirectTo(
      getSignInStatusPath(GoogleSignInStatus.EMAIL_UNVERIFIED, flow.next),
    );
  }

  if (
    answer.status === HTTP_BAD_GATEWAY &&
    code === GoogleSignInErrorCode.GOOGLE_UNAVAILABLE
  ) {
    return redirectTo(
      getSignInStatusPath(GoogleSignInStatus.UNAVAILABLE, flow.next),
    );
  }

  // 401 `google-rejected`, 429 and anything unexpected: one status.
  return failed;
};

/**
 * `GET /api/auth/google/callback?code=&state=` (ADR-0026, decision 11): where
 * Google sends the browser back. The flow cookie is read and deleted in every
 * outcome. Without it, with a `state` that is missing, repeated or different
 * (compared without leaking where), or with an `error`, the backend is not
 * called and no session is made. Otherwise the code goes to
 * `POST /auth/google` and the answer decides: a session (`/auth/complete`), a
 * pending link (`/sign-in/link-google`) or a status of `/sign-in`. No log line
 * names a code, a state or an address.
 */
const getGoogleCallbackResponse = async (
  request: Request,
): Promise<Response> => {
  const cookieStore = await cookies();
  const flow = readGoogleFlowCookie(cookieStore);

  deleteGoogleFlowCookie(cookieStore);

  if (flow === null) {
    return redirectTo(getSignInStatusPath(GoogleSignInStatus.FAILED, null));
  }

  // The intent comes from the cookie only, never from this request.
  const isLink = flow.intent === GoogleFlowIntent.LINK;
  const getFailurePath = (isCancelled: boolean): string => {
    if (isLink) {
      return getSettingsStatusPath(
        isCancelled
          ? GoogleSettingsStatus.CANCELLED
          : GoogleSettingsStatus.FAILED,
      );
    }

    return getSignInStatusPath(
      isCancelled ? GoogleSignInStatus.CANCELLED : GoogleSignInStatus.FAILED,
      flow.next,
    );
  };
  const parameters = new URL(request.url).searchParams;
  const state = getSingleParameter(parameters, "state");

  if (state === null || !isSameState(state, flow.state)) {
    return redirectTo(getFailurePath(false));
  }

  if (parameters.has("error")) {
    return redirectTo(
      getFailurePath(getSingleParameter(parameters, "error") === ACCESS_DENIED),
    );
  }

  const body = googleSignInRequestValidationSchema.safeParse({
    code: getSingleParameter(parameters, "code"),
    codeVerifier: flow.codeVerifier,
    nonce: flow.nonce,
  });

  if (!body.success) {
    return redirectTo(getFailurePath(false));
  }

  if (isLink) {
    return await finishLink(await postGooglePending(body.data));
  }

  const answer = await postGoogleSignIn(body.data);

  if (answer === null) {
    return redirectTo(
      getSignInStatusPath(GoogleSignInStatus.FAILED, flow.next),
    );
  }

  return await finishSignIn(answer, flow);
};

export { getGoogleCallbackResponse };
