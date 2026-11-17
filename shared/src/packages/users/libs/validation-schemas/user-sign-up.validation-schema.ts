import { z } from "zod";
import { UserValidationMessage, UserValidationRule } from "../enums/enums";
import { hasControlCharacter } from "../helpers/helpers";
import {
  userEmail,
  userNewPassword,
} from "./user-credential-fields.validation-schema";

const userSignUp = z.object({
  fullName: z
    .string()
    .trim()
    .min(1, UserValidationMessage.FULL_NAME_REQUIRED)
    .min(
      UserValidationRule.FULL_NAME_MIN_LENGTH,
      UserValidationMessage.FULL_NAME_TOO_SHORT,
    )
    .max(
      UserValidationRule.FULL_NAME_MAX_LENGTH,
      UserValidationMessage.FULL_NAME_TOO_LONG,
    )
    .refine(
      (fullName) => !hasControlCharacter(fullName),
      UserValidationMessage.FULL_NAME_INVALID_CHARACTERS,
    ),
  email: userEmail,
  password: userNewPassword,
  hasAcceptedTerms: z
    .boolean()
    .refine(
      (hasAccepted) => hasAccepted,
      UserValidationMessage.TERMS_NOT_ACCEPTED,
    ),
});

export { userSignUp };
