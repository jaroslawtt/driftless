import {
  AuthApiPath,
  AuthForwardedHeader,
  type AuthMeResponseDto,
  AuthMessage,
  type AuthSessionResponseDto,
  PasswordResetErrorCode,
  type PasswordResetRequestResponseDto,
  PasswordResetRule,
  passwordResetConfirmValidationSchema,
  passwordResetRequestValidationSchema,
  userSignInValidationSchema,
  userSignUpValidationSchema,
  UserValidationMessage,
} from "@shared/index";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { type AuthService } from "./auth.service";
import { InvalidCredentialsError } from "./libs/exceptions/exceptions";
import { getClientAddress } from "./libs/helpers/helpers";
import { HttpCode } from "~/libs/enums/enums";
import { HttpError } from "~/libs/exceptions/exceptions";
import { RateLimitedError } from "~/libs/packages/rate-limiter/rate-limiter";
import { type SessionPlugin } from "~/libs/plugins/plugins";
import {
  InvalidResetTokenError,
  type PasswordResetService,
} from "~/packages/password-reset/password-reset";
import {
  UserEmailTakenError,
  type UserAvatarRepository,
} from "~/packages/users/users";

type Constructor = {
  authService: Pick<
    AuthService,
    "getSessionExpiry" | "hasPassword" | "signIn" | "signOut" | "signUp"
  >;
  passwordResetService: Pick<PasswordResetService, "confirm" | "request">;
  sessionPlugin: SessionPlugin;
  // GET /auth/me names the version of the user's own avatar (ADR-0024,
  // decision 9).
  userAvatarRepository: Pick<UserAvatarRepository, "findVersion">;
};

// The address the Next server forwarded (ADR-0024, decision 6), as the key
// of the rate limiters; "unknown" without one.
const readClientAddress = (context: Context): string => {
  return getClientAddress(
    context.req.header(AuthForwardedHeader.CLIENT_ADDRESS),
  );
};

// The browser's user agent the Next server forwarded, for the new session
// (ADR-0024, decision 6): a hint the client writes, never proof.
const readUserAgent = (context: Context): string | undefined => {
  return context.req.header(AuthForwardedHeader.USER_AGENT);
};

// 429 with the seconds to the next token (ADR-0024, decision 7); any other
// error goes on to the caller's handling.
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

class AuthController {
  public routes = new Hono();

  public constructor({
    authService,
    passwordResetService,
    sessionPlugin,
    userAvatarRepository,
  }: Constructor) {
    // The reset routes take no session; their bodies are small (ADR-0024,
    // decision 15): past 4 KiB, 413 before the body is read.
    const resetBodyLimit = bodyLimit({
      maxSize: PasswordResetRule.REQUEST_BODY_MAX_BYTES,
      onError: () => {
        throw new HttpError({
          message: "Invalid password reset payload",
          status: HttpCode.CONTENT_TOO_LARGE,
        });
      },
    });

    this.routes.post(AuthApiPath.SIGN_IN, async (context) => {
      const payload = await context.req.json().catch(() => null);
      const result = userSignInValidationSchema.safeParse(payload);

      if (!result.success) {
        return context.json(
          { message: "Invalid credentials payload" },
          HttpCode.UNPROCESSABLE_ENTITY,
        );
      }

      // An unknown email and a wrong password both reject with
      // InvalidCredentialsError and get the same 401 and the same body.
      const response = await authService
        .signIn(result.data, {
          clientAddress: readClientAddress(context),
          userAgent: readUserAgent(context),
        })
        .catch(mapRateLimited)
        .catch((error: unknown) => {
          if (error instanceof InvalidCredentialsError) {
            throw new HttpError({
              cause: error,
              message: UserValidationMessage.INVALID_CREDENTIALS,
              status: HttpCode.UNAUTHORIZED,
            });
          }

          throw error;
        });

      return context.json(response satisfies AuthSessionResponseDto);
    });

    this.routes.post(AuthApiPath.SIGN_UP, async (context) => {
      const payload = await context.req.json().catch(() => null);
      const result = userSignUpValidationSchema.safeParse(payload);

      if (!result.success) {
        return context.json(
          { message: "Invalid sign-up payload" },
          HttpCode.UNPROCESSABLE_ENTITY,
        );
      }

      // The service reports a taken email as the domain UserEmailTakenError;
      // the HTTP answer to it is decided here. The server application's
      // onError turns the HttpError into `{ message }` with status 409.
      const response = await authService
        .signUp(result.data, { userAgent: readUserAgent(context) })
        .catch((error: unknown) => {
          if (error instanceof UserEmailTakenError) {
            throw new HttpError({
              cause: error,
              message: UserValidationMessage.EMAIL_TAKEN,
              status: HttpCode.CONFLICT,
            });
          }

          throw error;
        });

      return context.json(response satisfies AuthSessionResponseDto);
    });

    // One answer for every address the schema accepts (ADR-0024, decision
    // 5): 202 and the same body. Only the client address's bucket refuses.
    this.routes.post(
      AuthApiPath.PASSWORD_RESET_REQUEST,
      resetBodyLimit,
      async (context) => {
        const payload = await context.req.json().catch(() => null);
        const result = passwordResetRequestValidationSchema.safeParse(payload);

        if (!result.success) {
          return context.json(
            { message: "Invalid password reset payload" },
            HttpCode.UNPROCESSABLE_ENTITY,
          );
        }

        await passwordResetService
          .request({
            clientAddress: readClientAddress(context),
            email: result.data.email,
          })
          .catch(mapRateLimited);

        return context.json(
          {
            message: AuthMessage.PASSWORD_RESET_REQUESTED,
          } satisfies PasswordResetRequestResponseDto,
          HttpCode.ACCEPTED,
        );
      },
    );

    // 204 and nobody signed in: the page sends the user to sign-in with the
    // new password (ADR-0024, decision 4). An unknown, expired and used
    // token are one 400.
    this.routes.post(
      AuthApiPath.PASSWORD_RESET_CONFIRM,
      resetBodyLimit,
      async (context) => {
        const payload = await context.req.json().catch(() => null);
        const result = passwordResetConfirmValidationSchema.safeParse(payload);

        if (!result.success) {
          return context.json(
            { message: "Invalid password reset payload" },
            HttpCode.UNPROCESSABLE_ENTITY,
          );
        }

        const isInvalidToken = await passwordResetService
          .confirm({
            clientAddress: readClientAddress(context),
            password: result.data.password,
            token: result.data.token,
          })
          .then(() => false)
          .catch(mapRateLimited)
          .catch((error: unknown) => {
            if (error instanceof InvalidResetTokenError) {
              return true;
            }

            throw error;
          });

        if (isInvalidToken) {
          return context.json(
            {
              code: PasswordResetErrorCode.INVALID_TOKEN,
              message: AuthMessage.PASSWORD_RESET_INVALID_TOKEN,
            },
            HttpCode.BAD_REQUEST,
          );
        }

        return context.body(null, HttpCode.NO_CONTENT);
      },
    );

    // Behind the session plugin: without a valid session it answers 401
    // before these handlers run.
    this.routes.get(AuthApiPath.ME, sessionPlugin, async (context) => {
      // The session was valid a moment ago; null only if it ended in
      // between, and then the field is simply absent.
      const user = context.get("user");
      const [expiresAt, avatarVersion, hasPassword] = await Promise.all([
        authService.getSessionExpiry(context.get("sessionToken")),
        userAvatarRepository.findVersion(user.id),
        authService.hasPassword(user.id),
      ]);

      return context.json({
        user: { ...user, avatarVersion, hasPassword },
        ...(expiresAt === null ? {} : { session: { expiresAt } }),
      } satisfies AuthMeResponseDto);
    });

    this.routes.post(AuthApiPath.SIGN_OUT, sessionPlugin, async (context) => {
      await authService.signOut(context.get("sessionToken"));

      return context.body(null, HttpCode.NO_CONTENT);
    });
  }
}

export { AuthController };
