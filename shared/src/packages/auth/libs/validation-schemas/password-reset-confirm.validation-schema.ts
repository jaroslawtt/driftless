import { z } from "zod";
import { userNewPasswordValidationSchema } from "../../../users/users";
import { AuthMessage, PasswordResetRule } from "../enums/enums";

// POST /auth/password-reset/confirm (ADR-0024, decisions 4 and 5): the token
// from the link's fragment and the new password, by the sign-up rules.
const passwordResetConfirm = z.strictObject({
  token: z
    .string()
    .regex(
      PasswordResetRule.TOKEN_PATTERN,
      AuthMessage.PASSWORD_RESET_INVALID_TOKEN,
    ),
  password: userNewPasswordValidationSchema,
});

export { passwordResetConfirm };
