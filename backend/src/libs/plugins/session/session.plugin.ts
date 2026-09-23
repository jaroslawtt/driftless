import { createMiddleware } from "hono/factory";
import { HttpCode } from "~/libs/enums/enums";
import { HttpError } from "~/libs/exceptions/exceptions";
import { type UserObject } from "~/packages/users/users";

// What a route behind the plugin reads from the context: `user` for who is
// calling, `sessionToken` for the session to revoke on sign-out.
type SessionEnv = {
  Variables: {
    sessionToken: string;
    user: UserObject;
  };
};

type Constructor = {
  // The user of a valid session with this token, or null for an unknown,
  // revoked or expired one.
  authenticate: (token: string) => Promise<null | UserObject>;
};

// One message for every reason: no header, a malformed one, an unknown,
// revoked or expired token. The client learns only that it must sign in.
const UNAUTHORIZED_MESSAGE = "Authentication required";

// RFC 6750: "Bearer", one space, the token. The scheme name is
// case-insensitive (RFC 9110); anything else in the header is malformed.
const BEARER_PATTERN = /^Bearer (\S+)$/i;

const readBearerToken = (header: string | undefined): null | string => {
  return BEARER_PATTERN.exec(header ?? "")?.[1] ?? null;
};

// Session check for routes that need a signed-in user (ADR-0005, decision 4).
// A route opts in by listing the middleware before its handler; the handler
// then reads the typed `user` and `sessionToken` from the context. A request
// without a valid session never reaches the handler: the HttpError becomes a
// 401 `{ message }` in the server application's onError.
const createSessionPlugin = ({ authenticate }: Constructor) => {
  return createMiddleware<SessionEnv>(async (context, next) => {
    const token = readBearerToken(context.req.header("authorization"));
    const user = token === null ? null : await authenticate(token);

    if (token === null || user === null) {
      // RFC 6750 §3: a 401 for a protected resource names the scheme.
      throw new HttpError({
        headers: { "WWW-Authenticate": "Bearer" },
        message: UNAUTHORIZED_MESSAGE,
        status: HttpCode.UNAUTHORIZED,
      });
    }

    context.set("sessionToken", token);
    context.set("user", user);

    await next();
  });
};

type SessionPlugin = ReturnType<typeof createSessionPlugin>;

export { createSessionPlugin, type SessionEnv, type SessionPlugin };
