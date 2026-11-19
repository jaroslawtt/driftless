import {
  AccountApiPath,
  type AccountAvatarResponseDto,
  type AccountDeletionSummaryResponseDto,
  AccountErrorCode,
  AccountMessage,
  AccountRule,
  type AccountSessionsResponseDto,
  type AccountSessionsRevokeOthersResponseDto,
  type AccountUserResponseDto,
  accountDeleteValidationSchema,
  accountEmailChangeValidationSchema,
  accountPasswordChangeValidationSchema,
  accountProfileUpdateValidationSchema,
  UserValidationMessage,
} from "@shared/index";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { HTTPException } from "hono/http-exception";
import { type AccountService } from "./account.service";
import {
  AccountGoneError,
  EmailMismatchError,
  PasswordRequiredError,
  SameEmailError,
  WrongPasswordError,
} from "./libs/exceptions/exceptions";
import { HttpCode } from "~/libs/enums/enums";
import { HttpError } from "~/libs/exceptions/exceptions";
import { RateLimitedError } from "~/libs/packages/rate-limiter/rate-limiter";
import { type SessionEnv, type SessionPlugin } from "~/libs/plugins/plugins";
import {
  CurrentSessionError,
  SessionNotFoundError,
} from "~/packages/sessions/sessions";
import {
  toAvatarHttpError,
  UserAvatarError,
} from "~/packages/user-avatars/user-avatars";
import { UserEmailTakenError } from "~/packages/users/users";

type Constructor = {
  accountService: Pick<
    AccountService,
    | "changeEmail"
    | "changePassword"
    | "deleteAccount"
    | "listSessions"
    | "removeAvatar"
    | "revokeOtherSessions"
    | "revokeSession"
    | "summarizeDeletion"
    | "updateAvatar"
    | "updateFullName"
  >;
  sessionPlugin: SessionPlugin;
};

// Who is asking, as the session plugin put it on the context.
const readCaller = (
  context: Context<SessionEnv>,
): { sessionId: string; userId: string } => {
  return {
    sessionId: context.get("sessionId"),
    userId: context.get("user").id,
  };
};

const PASSWORD_REQUIRED_MESSAGE = "Set a password for this account first";

// The refusals the service makes, as HTTP (ADR-0024, decision 5): 401 for an
// account gone since the session was read (the session plugin's answer), 429 with
// the seconds to the next token, 404, 409 with the sign-up message for a
// taken email. The coded refusals (403 `wrong-password`, 409
// `current-session`, 422 `same-email`) are answered by their routes.
// Anything else goes on to the server's onError (500).
const toHttpError = (error: unknown): never => {
  if (error instanceof AccountGoneError) {
    throw new HttpError({
      cause: error,
      headers: { "WWW-Authenticate": "Bearer" },
      message: AccountMessage.AUTHENTICATION_REQUIRED,
      status: HttpCode.UNAUTHORIZED,
    });
  }

  // 409 `password-required` (ADR-0026, decision 5): the account has no
  // password. Answered here, for every route that needs one, with the code
  // the plain HttpError cannot carry.
  if (error instanceof PasswordRequiredError) {
    throw new HTTPException(HttpCode.CONFLICT, {
      cause: error,
      res: Response.json(
        {
          code: AccountErrorCode.PASSWORD_REQUIRED,
          message: PASSWORD_REQUIRED_MESSAGE,
        },
        { status: HttpCode.CONFLICT },
      ),
    });
  }

  if (error instanceof UserAvatarError) {
    toAvatarHttpError(error);
  }

  if (error instanceof RateLimitedError) {
    throw new HttpError({
      cause: error,
      headers: { "Retry-After": String(error.retryAfterSeconds) },
      message: AccountMessage.RATE_LIMITED,
      status: HttpCode.TOO_MANY_REQUESTS,
    });
  }

  if (error instanceof UserEmailTakenError) {
    throw new HttpError({
      cause: error,
      message: UserValidationMessage.EMAIL_TAKEN,
      status: HttpCode.CONFLICT,
    });
  }

  if (error instanceof SessionNotFoundError) {
    throw new HttpError({
      cause: error,
      message: AccountMessage.SESSION_NOT_FOUND,
      status: HttpCode.NOT_FOUND,
    });
  }

  throw error;
};

// The caller's own account (ADR-0024, decisions 5-8, 11, 15): every route
// behind the session plugin. Order of refusals: 401, then 413 and 422, then
// 429, then 403, 404, 409, the email's 422 `same-email` and the deletion's
// 422 `email-mismatch`.
class AccountController {
  public routes = new Hono();

  public constructor({ accountService, sessionPlugin }: Constructor) {
    // Past 4 KiB, 413 before the body is read.
    const limitBody = (message: string) =>
      bodyLimit({
        maxSize: AccountRule.REQUEST_BODY_MAX_BYTES,
        onError: () => {
          throw new HttpError({
            message,
            status: HttpCode.CONTENT_TOO_LARGE,
          });
        },
      });
    const passwordBodyLimit = limitBody(
      AccountMessage.INVALID_PASSWORD_PAYLOAD,
    );

    this.routes.patch(
      AccountApiPath.PROFILE,
      sessionPlugin,
      limitBody(AccountMessage.INVALID_PROFILE_PAYLOAD),
      async (context) => {
        const payload = await context.req.json().catch(() => null);
        const result = accountProfileUpdateValidationSchema.safeParse(payload);

        if (!result.success) {
          return context.json(
            { message: AccountMessage.INVALID_PROFILE_PAYLOAD },
            HttpCode.UNPROCESSABLE_ENTITY,
          );
        }

        const user = await accountService
          .updateFullName(readCaller(context), result.data)
          .catch(toHttpError);

        return context.json({ user } satisfies AccountUserResponseDto);
      },
    );

    this.routes.post(
      AccountApiPath.EMAIL,
      sessionPlugin,
      limitBody(AccountMessage.INVALID_EMAIL_PAYLOAD),
      async (context) => {
        const payload = await context.req.json().catch(() => null);
        const result = accountEmailChangeValidationSchema.safeParse(payload);

        if (!result.success) {
          return context.json(
            { message: AccountMessage.INVALID_EMAIL_PAYLOAD },
            HttpCode.UNPROCESSABLE_ENTITY,
          );
        }

        const outcome = await accountService
          .changeEmail(readCaller(context), result.data)
          .then((user) => ({ status: "changed" as const, user }))
          .catch((error: unknown) => {
            if (error instanceof WrongPasswordError) {
              return { status: "wrong-password" as const };
            }

            if (error instanceof SameEmailError) {
              return { status: "same-email" as const };
            }

            return toHttpError(error);
          });

        switch (outcome.status) {
          case "wrong-password": {
            return context.json(
              {
                code: AccountErrorCode.WRONG_PASSWORD,
                message: AccountMessage.WRONG_PASSWORD,
              },
              HttpCode.FORBIDDEN,
            );
          }
          case "same-email": {
            return context.json(
              {
                code: AccountErrorCode.SAME_EMAIL,
                message: AccountMessage.SAME_EMAIL,
              },
              HttpCode.UNPROCESSABLE_ENTITY,
            );
          }
          case "changed": {
            return context.json({
              user: outcome.user,
            } satisfies AccountUserResponseDto);
          }
          default: {
            const exhaustive: never = outcome;

            return exhaustive;
          }
        }
      },
    );

    this.routes.post(
      AccountApiPath.PASSWORD,
      sessionPlugin,
      passwordBodyLimit,
      async (context) => {
        const payload = await context.req.json().catch(() => null);
        const result = accountPasswordChangeValidationSchema.safeParse(payload);

        if (!result.success) {
          return context.json(
            { message: AccountMessage.INVALID_PASSWORD_PAYLOAD },
            HttpCode.UNPROCESSABLE_ENTITY,
          );
        }

        const isWrongPassword = await accountService
          .changePassword(readCaller(context), result.data)
          .then(() => false)
          .catch((error: unknown) => {
            if (error instanceof WrongPasswordError) {
              return true;
            }

            return toHttpError(error);
          });

        if (isWrongPassword) {
          return context.json(
            {
              code: AccountErrorCode.WRONG_PASSWORD,
              message: AccountMessage.WRONG_PASSWORD,
            },
            HttpCode.FORBIDDEN,
          );
        }

        return context.body(null, HttpCode.NO_CONTENT);
      },
    );

    this.routes.get(
      AccountApiPath.DELETION_SUMMARY,
      sessionPlugin,
      async (context) => {
        const summary = await accountService.summarizeDeletion(
          readCaller(context),
        );

        return context.json(
          summary satisfies AccountDeletionSummaryResponseDto,
        );
      },
    );

    // A POST, not a DELETE with a body: some proxies drop it (ADR-0024,
    // decision 5). 204 once the account is gone.
    this.routes.post(
      AccountApiPath.DELETE,
      sessionPlugin,
      limitBody(AccountMessage.INVALID_DELETE_PAYLOAD),
      async (context) => {
        const payload = await context.req.json().catch(() => null);
        const result = accountDeleteValidationSchema.safeParse(payload);

        if (!result.success) {
          return context.json(
            { message: AccountMessage.INVALID_DELETE_PAYLOAD },
            HttpCode.UNPROCESSABLE_ENTITY,
          );
        }

        const outcome = await accountService
          .deleteAccount(readCaller(context), result.data)
          .then(() => "deleted" as const)
          .catch((error: unknown) => {
            if (error instanceof WrongPasswordError) {
              return "wrong-password" as const;
            }

            if (error instanceof EmailMismatchError) {
              return "email-mismatch" as const;
            }

            return toHttpError(error);
          });

        switch (outcome) {
          case "wrong-password": {
            return context.json(
              {
                code: AccountErrorCode.WRONG_PASSWORD,
                message: AccountMessage.WRONG_PASSWORD,
              },
              HttpCode.FORBIDDEN,
            );
          }
          case "email-mismatch": {
            return context.json(
              {
                code: AccountErrorCode.EMAIL_MISMATCH,
                message: AccountMessage.EMAIL_MISMATCH,
              },
              HttpCode.UNPROCESSABLE_ENTITY,
            );
          }
          case "deleted": {
            return context.body(null, HttpCode.NO_CONTENT);
          }
          default: {
            const exhaustive: never = outcome;

            return exhaustive;
          }
        }
      },
    );

    this.routes.get(AccountApiPath.SESSIONS, sessionPlugin, async (context) => {
      const items = await accountService.listSessions(readCaller(context));

      return context.json({ items } satisfies AccountSessionsResponseDto);
    });

    // A POST, so `revoke-others` never reaches the DELETE's `:sessionId`.
    this.routes.post(
      AccountApiPath.SESSIONS_REVOKE_OTHERS,
      sessionPlugin,
      async (context) => {
        const revoked = await accountService
          .revokeOtherSessions(readCaller(context))
          .catch(toHttpError);

        return context.json({
          revoked,
        } satisfies AccountSessionsRevokeOthersResponseDto);
      },
    );

    this.routes.delete(
      AccountApiPath.SESSION,
      sessionPlugin,
      async (context) => {
        const isCurrent = await accountService
          .revokeSession(readCaller(context), context.req.param("sessionId"))
          .then(() => false)
          .catch((error: unknown) => {
            if (error instanceof CurrentSessionError) {
              return true;
            }

            return toHttpError(error);
          });

        if (isCurrent) {
          return context.json(
            {
              code: AccountErrorCode.CURRENT_SESSION,
              message: AccountMessage.CURRENT_SESSION,
            },
            HttpCode.CONFLICT,
          );
        }

        return context.body(null, HttpCode.NO_CONTENT);
      },
    );

    // The picture's bytes are the body (ADR-0024, decision 9), read by the
    // service within 512 KiB: no body parser, no `bodyLimit`.
    this.routes.put(AccountApiPath.AVATAR, sessionPlugin, async (context) => {
      const header = context.req.header("content-length");
      const isCount = header === undefined || /^\d{1,15}$/.test(header);
      const avatarVersion = await accountService
        .updateAvatar(readCaller(context), {
          body: context.req.raw.body,
          contentLength:
            header === undefined || !isCount ? null : Number(header),
          lengthError: isCount ? null : new UserAvatarError("bad-length"),
        })
        .catch(toHttpError);

      return context.json({ avatarVersion } satisfies AccountAvatarResponseDto);
    });

    this.routes.delete(
      AccountApiPath.AVATAR,
      sessionPlugin,
      async (context) => {
        await accountService
          .removeAvatar(readCaller(context))
          .catch(toHttpError);

        return context.body(null, HttpCode.NO_CONTENT);
      },
    );
  }
}

export { AccountController };
