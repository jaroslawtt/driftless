import { z } from "zod";
import { UserValidationMessage, UserValidationRule } from "../enums/enums";
import { hasControlCharacter } from "../helpers/helpers";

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
    )
    .regex(
      UserValidationRule.PASSWORD_NUMBER_REGEX,
      UserValidationMessage.PASSWORD_NEEDS_NUMBER,
    ),
  hasAcceptedTerms: z
    .boolean()
    .refine(
      (hasAccepted) => hasAccepted,
      UserValidationMessage.TERMS_NOT_ACCEPTED,
    ),
});

export { userSignUp };
