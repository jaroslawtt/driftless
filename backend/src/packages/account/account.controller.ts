import {
  AccountApiPath,
  type AccountPublicationsResponseDto,
  type AccountAvatarResponseDto,
  type AccountDeletionSummaryResponseDto,
  AccountErrorCode,
  type AccountGoogleLinkResponseDto,
  type AccountGooglePendingResponseDto,
  type AccountGoogleResponseDto,
  AccountMessage,
  type AccountPasswordSetupResponseDto,
  AccountRule,
  type AccountSessionsResponseDto,
  type AccountSessionsRevokeOthersResponseDto,
  type AccountUserResponseDto,
  accountDeleteValidationSchema,
  accountEmailChangeValidationSchema,
  accountGoogleDisconnectValidationSchema,
  accountGoogleLinkRequestValidationSchema,
  accountGooglePendingRequestValidationSchema,
  accountPasswordSetupRequestValidationSchema,
  GoogleSignInErrorCode,
  accountPasswordChangeValidationSchema,
  accountProfileUpdateValidationSchema,
  UserValidationMessage,
} from "@shared/index";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { HTTPException } from "hono/http-exception";
import { type ContentfulStatusCode } from "hono/utils/http-status";
import { type AccountService } from "./account.service";
import {
  AccountGoneError,
  EmailMismatchError,
  PasswordAlreadySetError,
  PasswordRequiredError,
  SameEmailError,
  WrongPasswordError,
} from "./libs/exceptions/exceptions";
import { HttpCode } from "~/libs/enums/enums";
import { HttpError } from "~/libs/exceptions/exceptions";
import {
  OidcEmailUnverifiedError,
  OidcRejectedError,
  OidcUnavailableError,
} from "~/libs/packages/oidc-client/oidc-client";
import { RateLimitedError } from "~/libs/packages/rate-limiter/rate-limiter";
import { type SessionEnv, type SessionPlugin } from "~/libs/plugins/plugins";
import { type DocumentPublicationService } from "~/packages/document-publications/document-publications";
import {
  AlreadyLinkedError,
  GoogleSignInMessage,
  IdentityTakenError,
  LinkExpiredError,
  NotLinkedError,
} from "~/packages/google-sign-in/google-sign-in";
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
    | "createGooglePending"
    | "deleteAccount"
    | "disconnectGoogle"
    | "getGoogle"
    | "linkGoogle"
    | "requestPasswordSetup"
    | "listSessions"
    | "removeAvatar"
    | "revokeOtherSessions"
    | "revokeSession"
    | "summarizeDeletion"
    | "updateAvatar"
    | "updateFullName"
  >;
  // Google is on only with a client id and secret (ADR-0026, decision 10).
  // Off: the /google routes answer 404, before the session is read.
  isGoogleEnabled?: boolean;
  // The caller's published pages (ADR-0029, decision 16): served only with
  // web publishing on (decision 15), else 404 before the session is read.
  isWebPublishingEnabled?: boolean;
  publications?: Pick<DocumentPublicationService, "listOwned">;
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

// Null for text that is not JSON (a body of nothing but a word).
const parseJson = (text: null | string): unknown => {
  if (text === null) {
    return null;
  }

  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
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

// The coded refusals of the Google routes as HTTP, or null for anything else
// (ADR-0026, decision 5).
const toGoogleAnswer = (context: Context, error: unknown): Response | null => {
  const coded = (
    code: string,
    message: string,
    status: ContentfulStatusCode,
  ): Response => context.json({ code, message }, status);

  if (error instanceof OidcUnavailableError) {
    return coded(
      GoogleSignInErrorCode.GOOGLE_UNAVAILABLE,
      GoogleSignInMessage.GOOGLE_UNAVAILABLE,
      HttpCode.BAD_GATEWAY,
    );
  }

  if (error instanceof OidcRejectedError) {
    return coded(
      GoogleSignInErrorCode.GOOGLE_REJECTED,
      GoogleSignInMessage.GOOGLE_REJECTED,
      HttpCode.UNAUTHORIZED,
    );
  }

  if (error instanceof OidcEmailUnverifiedError) {
    return coded(
      GoogleSignInErrorCode.EMAIL_UNVERIFIED,
      GoogleSignInMessage.EMAIL_UNVERIFIED,
      HttpCode.UNPROCESSABLE_ENTITY,
    );
  }

  if (error instanceof AlreadyLinkedError) {
    return coded(
      GoogleSignInErrorCode.ALREADY_LINKED,
      GoogleSignInMessage.ALREADY_LINKED,
      HttpCode.CONFLICT,
    );
  }

  if (error instanceof IdentityTakenError) {
    return coded(
      GoogleSignInErrorCode.IDENTITY_TAKEN,
      GoogleSignInMessage.IDENTITY_TAKEN,
      HttpCode.CONFLICT,
    );
  }

  if (error instanceof NotLinkedError) {
    return coded(
      GoogleSignInErrorCode.NOT_LINKED,
      GoogleSignInMessage.NOT_LINKED,
      HttpCode.CONFLICT,
    );
  }

  if (error instanceof LinkExpiredError) {
    return coded(
      GoogleSignInErrorCode.LINK_EXPIRED,
      GoogleSignInMessage.LINK_EXPIRED,
      HttpCode.NOT_FOUND,
    );
  }

  if (error instanceof WrongPasswordError) {
    return coded(
      AccountErrorCode.WRONG_PASSWORD,
      AccountMessage.WRONG_PASSWORD,
      HttpCode.FORBIDDEN,
    );
  }

  return null;
};

// The caller's own account (ADR-0024, decisions 5-8, 11, 15): every route
// behind the session plugin. Order of refusals: 401, then 413 and 422, then
// 429, then 403, 404, 409, the email's 422 `same-email` and the deletion's
// 422 `email-mismatch`.
class AccountController {
  public routes = new Hono();

  public constructor({
    accountService,
    isGoogleEnabled = false,
    isWebPublishingEnabled = false,
    publications,
    sessionPlugin,
  }: Constructor) {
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

    if (isWebPublishingEnabled && publications !== undefined) {
      this.routes.get(
        AccountApiPath.PUBLICATIONS,
        sessionPlugin,
        async (context) => {
          return context.json(
            (await publications.listOwned(
              context.get("user").id,
            )) satisfies AccountPublicationsResponseDto,
          );
        },
      );
    } else {
      this.routes.get(AccountApiPath.PUBLICATIONS, () => {
        throw new HttpError({
          message: "Not found",
          status: HttpCode.NOT_FOUND,
        });
      });
    }

    // The state of the account's Google identity, then the pending link, the
    // link and the disconnect (ADR-0026, decisions 5-8). 404 while Google is
    // off comes first, before the session.
    if (isGoogleEnabled) {
      this.addGoogleRoutes({ accountService, limitBody, sessionPlugin });
    } else {
      const notFound = (): never => {
        throw new HttpError({
          message: GoogleSignInMessage.NOT_FOUND,
          status: HttpCode.NOT_FOUND,
        });
      };

      this.routes.get(AccountApiPath.GOOGLE, notFound);
      this.routes.post(AccountApiPath.GOOGLE, notFound);
      this.routes.post(AccountApiPath.GOOGLE_PENDING, notFound);
      this.routes.post(AccountApiPath.GOOGLE_DISCONNECT, notFound);
    }

    // Set a password for an account that has none (ADR-0026, decision 5):
    // the body is empty or `{}`.
    this.routes.post(
      AccountApiPath.PASSWORD_SETUP,
      sessionPlugin,
      limitBody(AccountMessage.INVALID_PASSWORD_SETUP_PAYLOAD),
      async (context) => {
        const text = await context.req.text().catch(() => null);
        const payload = text === "" ? {} : parseJson(text);

        if (
          !accountPasswordSetupRequestValidationSchema.safeParse(payload)
            .success
        ) {
          return context.json(
            { message: AccountMessage.INVALID_PASSWORD_SETUP_PAYLOAD },
            HttpCode.UNPROCESSABLE_ENTITY,
          );
        }

        const isAlreadySet = await accountService
          .requestPasswordSetup(readCaller(context))
          .then(() => false)
          .catch((error: unknown) => {
            if (error instanceof PasswordAlreadySetError) {
              return true;
            }

            return toHttpError(error);
          });

        if (isAlreadySet) {
          return context.json(
            {
              code: AccountErrorCode.PASSWORD_ALREADY_SET,
              message: AccountMessage.PASSWORD_ALREADY_SET,
            },
            HttpCode.CONFLICT,
          );
        }

        return context.json(
          {
            message: AccountMessage.PASSWORD_SETUP_REQUESTED,
          } satisfies AccountPasswordSetupResponseDto,
          HttpCode.ACCEPTED,
        );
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

  private addGoogleRoutes({
    accountService,
    limitBody,
    sessionPlugin,
  }: {
    accountService: Constructor["accountService"];
    limitBody: (message: string) => ReturnType<typeof bodyLimit>;
    sessionPlugin: SessionPlugin;
  }): void {
    const googleBodyLimit = limitBody(AccountMessage.INVALID_GOOGLE_PAYLOAD);
    const invalid = (context: Context): Response =>
      context.json(
        { message: AccountMessage.INVALID_GOOGLE_PAYLOAD },
        HttpCode.UNPROCESSABLE_ENTITY,
      );
    // A refusal the Google routes code, else the account's own mapping.
    const answerRefusal = (context: Context, error: unknown): Response => {
      const answer = toGoogleAnswer(context, error);

      if (answer !== null) {
        return answer;
      }

      return toHttpError(error);
    };

    this.routes.get(AccountApiPath.GOOGLE, sessionPlugin, async (context) => {
      const state = await accountService
        .getGoogle(readCaller(context))
        .catch(toHttpError);

      return context.json(state satisfies AccountGoogleResponseDto);
    });

    this.routes.post(
      AccountApiPath.GOOGLE_PENDING,
      sessionPlugin,
      googleBodyLimit,
      async (context) => {
        const payload = await context.req.json().catch(() => null);
        const result =
          accountGooglePendingRequestValidationSchema.safeParse(payload);

        if (!result.success) {
          return invalid(context);
        }

        const outcome = await accountService
          .createGooglePending(readCaller(context), result.data)
          .then((pending) => ({ pending }))
          .catch((error: unknown) => ({ error }));

        if ("error" in outcome) {
          return answerRefusal(context, outcome.error);
        }

        return context.json(
          outcome.pending satisfies AccountGooglePendingResponseDto,
        );
      },
    );

    this.routes.post(
      AccountApiPath.GOOGLE,
      sessionPlugin,
      googleBodyLimit,
      async (context) => {
        const payload = await context.req.json().catch(() => null);
        const result =
          accountGoogleLinkRequestValidationSchema.safeParse(payload);

        if (!result.success) {
          return invalid(context);
        }

        const outcome = await accountService
          .linkGoogle(readCaller(context), result.data)
          .then((linked) => ({ linked }))
          .catch((error: unknown) => ({ error }));

        if ("error" in outcome) {
          return answerRefusal(context, outcome.error);
        }

        return context.json(
          outcome.linked satisfies AccountGoogleLinkResponseDto,
        );
      },
    );

    this.routes.post(
      AccountApiPath.GOOGLE_DISCONNECT,
      sessionPlugin,
      googleBodyLimit,
      async (context) => {
        const payload = await context.req.json().catch(() => null);
        const result =
          accountGoogleDisconnectValidationSchema.safeParse(payload);

        if (!result.success) {
          return invalid(context);
        }

        const outcome = await accountService
          .disconnectGoogle(readCaller(context), result.data)
          .then(() => ({}))
          .catch((error: unknown) => ({ error }));

        if ("error" in outcome) {
          return answerRefusal(context, outcome.error);
        }

        return context.body(null, HttpCode.NO_CONTENT);
      },
    );
  }
}

export { AccountController };
