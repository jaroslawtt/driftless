const UserValidationMessage = {
  EMAIL_REQUIRED: "Email is required",
  EMAIL_INVALID: "Enter a valid email address",
  // Sign-up answers 409 with it (ADR-0005 accepts that it reveals the address).
  EMAIL_TAKEN: "An account with this email already exists",
  // Sign-in answers 401 with it for an unknown email and for a wrong password
  // alike, so the answer does not reveal which accounts exist (ADR-0005).
  INVALID_CREDENTIALS: "Invalid email or password",
  FULL_NAME_REQUIRED: "Full name is required",
  FULL_NAME_TOO_SHORT: "Full name must be at least 2 characters",
  FULL_NAME_TOO_LONG: "Full name must be at most 100 characters",
  FULL_NAME_INVALID_CHARACTERS:
    "Full name contains characters that are not allowed",
  PASSWORD_REQUIRED: "Password is required",
  PASSWORD_TOO_SHORT: "Password must be at least 8 characters",
  PASSWORD_NEEDS_NUMBER: "Password must contain at least one number",
  TERMS_NOT_ACCEPTED: "Accept the Terms to continue",
} as const;

export { UserValidationMessage };
