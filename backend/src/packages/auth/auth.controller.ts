import {
  AuthApiPath,
  type AuthMeResponseDto,
  type AuthSessionResponseDto,
  userSignInValidationSchema,
  userSignUpValidationSchema,
  UserValidationMessage,
} from "@shared/index";
import { Hono } from "hono";
import { type AuthService } from "./auth.service";
import { InvalidCredentialsError } from "./libs/exceptions/exceptions";
import { HttpCode } from "~/libs/enums/enums";
import { HttpError } from "~/libs/exceptions/exceptions";
import { type SessionPlugin } from "~/libs/plugins/plugins";
import { UserEmailTakenError } from "~/packages/users/users";

type Constructor = {
  authService: Pick<
    AuthService,
    "getSessionExpiry" | "signIn" | "signOut" | "signUp"
  >;
  sessionPlugin: SessionPlugin;
};

class AuthController {
  public routes = new Hono();

  public constructor({ authService, sessionPlugin }: Constructor) {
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
        .signIn(result.data)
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
        .signUp(result.data)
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

    // Behind the session plugin: without a valid session it answers 401
    // before these handlers run.
    this.routes.get(AuthApiPath.ME, sessionPlugin, async (context) => {
      // The session was valid a moment ago; null only if it ended in
      // between, and then the field is simply absent.
      const expiresAt = await authService.getSessionExpiry(
        context.get("sessionToken"),
      );

      return context.json({
        user: context.get("user"),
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
