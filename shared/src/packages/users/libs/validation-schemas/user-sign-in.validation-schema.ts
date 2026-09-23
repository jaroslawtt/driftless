import { z } from "zod";
import { UserValidationMessage, UserValidationRule } from "../enums/enums";
import { hasControlCharacter } from "../helpers/helpers";

const userSignIn = z.object({
  email: z
    .string()
    .trim()
    .min(1, UserValidationMessage.EMAIL_REQUIRED)
    .email(UserValidationMessage.EMAIL_INVALID)
    .refine(
      (email) => !hasControlCharacter(email),
      UserValidationMessage.EMAIL_INVALID,
    ),
  password: z
    .string()
    .min(1, UserValidationMessage.PASSWORD_REQUIRED)
    .min(
      UserValidationRule.PASSWORD_MIN_LENGTH,
      UserValidationMessage.PASSWORD_TOO_SHORT,
    ),
});

export { userSignIn };
