import {
  AccountApiPath,
  AccountErrorCode,
  AccountMessage,
  AccountRule,
  type AccountSessionsResponseDto,
  type AccountSessionsRevokeOthersResponseDto,
  accountPasswordChangeValidationSchema,
} from "@shared/index";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { type AccountService } from "./account.service";
import { WrongPasswordError } from "./libs/exceptions/exceptions";
import { HttpCode } from "~/libs/enums/enums";
import { HttpError } from "~/libs/exceptions/exceptions";
import { RateLimitedError } from "~/libs/packages/rate-limiter/rate-limiter";
import { type SessionEnv, type SessionPlugin } from "~/libs/plugins/plugins";
import {
  CurrentSessionError,
  SessionNotFoundError,
} from "~/packages/sessions/sessions";

type Constructor = {
  accountService: Pick<
    AccountService,
    "changePassword" | "listSessions" | "revokeOtherSessions" | "revokeSession"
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

// The refusals the service makes, as HTTP (ADR-0024, decision 5): 429 with
// the seconds to the next token, 403 `wrong-password`, 404, 409
// `current-session`. Anything else goes on to the server's onError (500).
const toHttpError = (error: unknown): never => {
  if (error instanceof RateLimitedError) {
    throw new HttpError({
      cause: error,
      headers: { "Retry-After": String(error.retryAfterSeconds) },
      message: AccountMessage.RATE_LIMITED,
      status: HttpCode.TOO_MANY_REQUESTS,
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

// The caller's own account (ADR-0024, decisions 5-8, 15): every route behind
// the session plugin. Order of refusals: 401, then 413 and 422, then 429,
// then 403, 404 and 409.
class AccountController {
  public routes = new Hono();

  public constructor({ accountService, sessionPlugin }: Constructor) {
    // Past 4 KiB, 413 before the body is read.
    const passwordBodyLimit = bodyLimit({
      maxSize: AccountRule.REQUEST_BODY_MAX_BYTES,
      onError: () => {
        throw new HttpError({
          message: AccountMessage.INVALID_PASSWORD_PAYLOAD,
          status: HttpCode.CONTENT_TOO_LARGE,
        });
      },
    });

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
  }
}

export { AccountController };
