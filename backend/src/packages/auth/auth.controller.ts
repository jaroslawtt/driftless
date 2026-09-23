import {
  AuthApiPath,
  type AuthSessionResponseDto,
  type UserSignInResponseDto,
  userSignInValidationSchema,
  userSignUpValidationSchema,
  UserValidationMessage,
} from "@shared/index";
import { Hono } from "hono";
import { type AuthService } from "./auth.service";
import { HttpCode } from "~/libs/enums/enums";
import { HttpError } from "~/libs/exceptions/exceptions";
import { UserEmailTakenError } from "~/packages/users/users";

type Constructor = {
  authService: Pick<AuthService, "signUp">;
};

class AuthController {
  public routes = new Hono();

  public constructor({ authService }: Constructor) {
    this.routes.post(AuthApiPath.SIGN_IN, async (context) => {
      const payload = await context.req.json().catch(() => null);
      const result = userSignInValidationSchema.safeParse(payload);

      if (!result.success) {
        return context.json(
          { message: "Invalid credentials payload" },
          HttpCode.UNPROCESSABLE_ENTITY,
        );
      }

      // Nothing is persisted yet: the endpoint only acknowledges the request.
      return context.json({
        message: "Signed in successfully",
        email: result.data.email,
      } satisfies UserSignInResponseDto);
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
  }
}

export { AuthController };
