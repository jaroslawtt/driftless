import {
  AuthApiPath,
  AuthForwardedHeader,
  AuthMessage,
  type GoogleAuthorizationResponseDto,
  type GoogleEnabledResponseDto,
  GoogleSignInErrorCode,
  GoogleSignInRule,
  UserValidationMessage,
  googleAuthorizationRequestValidationSchema,
  googleLinkRequestValidationSchema,
  googleSignInRequestValidationSchema,
} from "@shared/index";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { type GoogleSignInService } from "./google-sign-in.service";
import { GoogleSignInMessage } from "./libs/constants/constants";
import {
  AccountChangedError,
  AlreadyLinkedError,
  IdentityTakenError,
  LinkExpiredError,
  LinkRequiredError,
} from "./libs/exceptions/exceptions";
import { HttpCode } from "~/libs/enums/enums";
import { HttpError } from "~/libs/exceptions/exceptions";
import {
  OidcEmailUnverifiedError,
  OidcRejectedError,
  OidcUnavailableError,
} from "~/libs/packages/oidc-client/oidc-client";
import { RateLimitedError } from "~/libs/packages/rate-limiter/rate-limiter";
import { InvalidCredentialsError } from "~/packages/auth/libs/exceptions/exceptions";
import { getClientAddress } from "~/packages/auth/libs/helpers/helpers";

type Constructor = {
  // Google is on only with a client id and secret (ADR-0026, decision 10).
  // Off: every route but GET answers 404 and the others are not asked for.
  isEnabled: boolean;
  service: Pick<GoogleSignInService, "link" | "signIn" | "startAuthorization">;
};

const readClientAddress = (context: Context): string => {
  return getClientAddress(
    context.req.header(AuthForwardedHeader.CLIENT_ADDRESS),
  );
};

const mapRateLimited = (error: unknown): never => {
  if (error instanceof RateLimitedError) {
    throw new HttpError({
      cause: error,
      headers: { "Retry-After": String(error.retryAfterSeconds) },
      message: AuthMessage.RATE_LIMITED,
      status: HttpCode.TOO_MANY_REQUESTS,
    });
  }

  throw error;
};

// The coded refusals of the service as HTTP; null for anything else, which
// goes on to the server's onError (500).
const toCodedAnswer = (context: Context, error: unknown): Response | null => {
  if (error instanceof OidcUnavailableError) {
    return context.json(
      {
        code: GoogleSignInErrorCode.GOOGLE_UNAVAILABLE,
        message: GoogleSignInMessage.GOOGLE_UNAVAILABLE,
      },
      HttpCode.BAD_GATEWAY,
    );
  }

  if (error instanceof OidcRejectedError) {
    return context.json(
      {
        code: GoogleSignInErrorCode.GOOGLE_REJECTED,
        message: GoogleSignInMessage.GOOGLE_REJECTED,
      },
      HttpCode.UNAUTHORIZED,
    );
  }

  if (error instanceof OidcEmailUnverifiedError) {
    return context.json(
      {
        code: GoogleSignInErrorCode.EMAIL_UNVERIFIED,
        message: GoogleSignInMessage.EMAIL_UNVERIFIED,
      },
      HttpCode.UNPROCESSABLE_ENTITY,
    );
  }

  if (error instanceof AlreadyLinkedError) {
    return context.json(
      {
        code: GoogleSignInErrorCode.ALREADY_LINKED,
        message: GoogleSignInMessage.ALREADY_LINKED,
      },
      HttpCode.CONFLICT,
    );
  }

  if (error instanceof AccountChangedError) {
    return context.json(
      {
        code: GoogleSignInErrorCode.ACCOUNT_CHANGED,
        message: GoogleSignInMessage.ACCOUNT_CHANGED,
      },
      HttpCode.CONFLICT,
    );
  }

  if (error instanceof IdentityTakenError) {
    return context.json(
      {
        code: GoogleSignInErrorCode.IDENTITY_TAKEN,
        message: GoogleSignInMessage.IDENTITY_TAKEN,
      },
      HttpCode.CONFLICT,
    );
  }

  if (error instanceof LinkExpiredError) {
    return context.json(
      {
        code: GoogleSignInErrorCode.LINK_EXPIRED,
        message: GoogleSignInMessage.LINK_EXPIRED,
      },
      HttpCode.NOT_FOUND,
    );
  }

  if (error instanceof InvalidCredentialsError) {
    // The body of a wrong password at POST /auth/sign-in.
    return context.json(
      { message: UserValidationMessage.INVALID_CREDENTIALS },
      HttpCode.UNAUTHORIZED,
    );
  }

  if (error instanceof LinkRequiredError) {
    return context.json(
      {
        code: GoogleSignInErrorCode.LINK_REQUIRED,
        message: GoogleSignInMessage.LINK_REQUIRED,
        linkToken: error.linkToken,
        email: error.email,
      },
      HttpCode.CONFLICT,
    );
  }

  return null;
};

// Google sign-in routes under /auth (ADR-0026, decisions 5, 7, 8 and 10), no
// session. Order of refusals: 404 (not configured), 413, 422, 429, then what
// depends on the provider and the database.
class GoogleSignInController {
  public routes = new Hono();

  public constructor({ isEnabled, service }: Constructor) {
    // The one route that always answers: the frontend decides by it whether
    // to draw the buttons.
    this.routes.get(AuthApiPath.GOOGLE, (context) => {
      return context.json({
        enabled: isEnabled,
      } satisfies GoogleEnabledResponseDto);
    });

    if (!isEnabled) {
      const notFound = (): never => {
        throw new HttpError({
          message: GoogleSignInMessage.NOT_FOUND,
          status: HttpCode.NOT_FOUND,
        });
      };

      this.routes.post(AuthApiPath.GOOGLE_AUTHORIZATION, notFound);
      this.routes.post(AuthApiPath.GOOGLE, notFound);
      this.routes.post(AuthApiPath.GOOGLE_LINK, notFound);

      return;
    }

    const bodyLimitGuard = bodyLimit({
      maxSize: GoogleSignInRule.REQUEST_BODY_MAX_BYTES,
      onError: () => {
        throw new HttpError({
          message: GoogleSignInMessage.INVALID_PAYLOAD,
          status: HttpCode.CONTENT_TOO_LARGE,
        });
      },
    });

    this.routes.post(
      AuthApiPath.GOOGLE_AUTHORIZATION,
      bodyLimitGuard,
      async (context) => {
        const payload = await context.req.json().catch(() => null);

        if (
          !googleAuthorizationRequestValidationSchema.safeParse(payload).success
        ) {
          return context.json(
            { message: GoogleSignInMessage.INVALID_PAYLOAD },
            HttpCode.UNPROCESSABLE_ENTITY,
          );
        }

        const outcome = await service
          .startAuthorization({ clientAddress: readClientAddress(context) })
          .then((start) => ({ start }))
          .catch(mapRateLimited)
          .catch((error: unknown) => ({ error }));

        if ("error" in outcome) {
          const answer = toCodedAnswer(context, outcome.error);

          if (answer === null) {
            throw outcome.error;
          }

          return answer;
        }

        return context.json(
          outcome.start satisfies GoogleAuthorizationResponseDto,
        );
      },
    );

    this.routes.post(
      AuthApiPath.GOOGLE_LINK,
      bodyLimitGuard,
      async (context) => {
        const payload = await context.req.json().catch(() => null);
        const result = googleLinkRequestValidationSchema.safeParse(payload);

        if (!result.success) {
          return context.json(
            { message: GoogleSignInMessage.INVALID_PAYLOAD },
            HttpCode.UNPROCESSABLE_ENTITY,
          );
        }

        const outcome = await service
          .link(result.data, {
            clientAddress: readClientAddress(context),
            userAgent: context.req.header(AuthForwardedHeader.USER_AGENT),
          })
          .then((response) => ({ response }))
          .catch(mapRateLimited)
          .catch((error: unknown) => ({ error }));

        if ("error" in outcome) {
          const answer = toCodedAnswer(context, outcome.error);

          if (answer === null) {
            throw outcome.error;
          }

          return answer;
        }

        return context.json(outcome.response);
      },
    );

    this.routes.post(AuthApiPath.GOOGLE, bodyLimitGuard, async (context) => {
      const payload = await context.req.json().catch(() => null);
      const result = googleSignInRequestValidationSchema.safeParse(payload);

      if (!result.success) {
        return context.json(
          { message: GoogleSignInMessage.INVALID_PAYLOAD },
          HttpCode.UNPROCESSABLE_ENTITY,
        );
      }

      const outcome = await service
        .signIn(result.data, {
          clientAddress: readClientAddress(context),
          userAgent: context.req.header(AuthForwardedHeader.USER_AGENT),
        })
        .then((signedIn) => ({ signedIn }))
        .catch(mapRateLimited)
        .catch((error: unknown) => ({ error }));

      if ("error" in outcome) {
        const answer = toCodedAnswer(context, outcome.error);

        if (answer === null) {
          throw outcome.error;
        }

        return answer;
      }

      return context.json(
        outcome.signedIn.response,
        outcome.signedIn.isCreated ? HttpCode.CREATED : HttpCode.OK,
      );
    });
  }
}

export { GoogleSignInController };
