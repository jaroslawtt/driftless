import {
  AuthApiPath,
  type AuthSessionResponseDto,
  type UserSignInResponseDto,
  userSignInValidationSchema,
  userSignUpValidationSchema,
} from "@shared/index";
import { Hono } from "hono";
import { type AuthService } from "./auth.service";
import { HttpCode } from "~/libs/enums/enums";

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

      // A taken email surfaces as an HttpError (409), which the server
      // application turns into the response.
      const response = await authService.signUp(result.data);

      return context.json(response satisfies AuthSessionResponseDto);
    });
  }
}

export { AuthController };
