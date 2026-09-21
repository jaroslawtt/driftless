import {
  AuthApiPath,
  type UserSignInResponseDto,
  type UserSignUpResponseDto,
  userSignInValidationSchema,
  userSignUpValidationSchema,
} from "@shared/index";
import { Hono } from "hono";

const UNPROCESSABLE_ENTITY = 422;

class AuthController {
  public routes = new Hono();

  public constructor() {
    this.routes.post(AuthApiPath.SIGN_IN, async (context) => {
      const payload = await context.req.json().catch(() => null);
      const result = userSignInValidationSchema.safeParse(payload);

      if (!result.success) {
        return context.json(
          { message: "Invalid credentials payload" },
          UNPROCESSABLE_ENTITY,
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
          UNPROCESSABLE_ENTITY,
        );
      }

      return context.json({
        message: "Account created successfully",
        email: result.data.email,
      } satisfies UserSignUpResponseDto);
    });
  }
}

export { AuthController };
