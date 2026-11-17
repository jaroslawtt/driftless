import { z } from "zod";
import { UserValidationMessage, UserValidationRule } from "../enums/enums";
import { userEmail } from "./user-credential-fields.validation-schema";

const userSignIn = z.object({
  email: userEmail,
  password: z
    .string()
    .min(1, UserValidationMessage.PASSWORD_REQUIRED)
    .min(
      UserValidationRule.PASSWORD_MIN_LENGTH,
      UserValidationMessage.PASSWORD_TOO_SHORT,
    ),
});

export { userSignIn };
