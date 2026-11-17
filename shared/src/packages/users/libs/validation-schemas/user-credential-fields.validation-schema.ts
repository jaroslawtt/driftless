import { z } from "zod";
import { UserValidationMessage, UserValidationRule } from "../enums/enums";
import { hasControlCharacter } from "../helpers/helpers";

// The email of a form that names an account: sign-up, sign-in and the
// password reset request read it by the same rule.
const userEmail = z
  .string()
  .trim()
  .min(1, UserValidationMessage.EMAIL_REQUIRED)
  .email(UserValidationMessage.EMAIL_INVALID)
  .refine(
    (email) => !hasControlCharacter(email),
    UserValidationMessage.EMAIL_INVALID,
  );

// A person's full name: at sign-up and when the settings change it
// (ADR-0024, decision 5). Presence sends it in every message of a room, so
// it has an upper bound.
const userFullName = z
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
  );

// A password being chosen: at sign-up and when a reset sets a new one
// (ADR-0024, decision 4). Sign-in checks only the length, so an account made
// before the digit rule can still sign in.
const userNewPassword = z
  .string()
  .min(1, UserValidationMessage.PASSWORD_REQUIRED)
  .min(
    UserValidationRule.PASSWORD_MIN_LENGTH,
    UserValidationMessage.PASSWORD_TOO_SHORT,
  )
  .regex(
    UserValidationRule.PASSWORD_NUMBER_REGEX,
    UserValidationMessage.PASSWORD_NEEDS_NUMBER,
  );

export { userEmail, userFullName, userNewPassword };
