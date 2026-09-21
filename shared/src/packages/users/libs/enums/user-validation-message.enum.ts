const UserValidationMessage = {
  EMAIL_REQUIRED: "Email is required",
  EMAIL_INVALID: "Enter a valid email address",
  FULL_NAME_REQUIRED: "Full name is required",
  FULL_NAME_TOO_SHORT: "Full name must be at least 2 characters",
  PASSWORD_REQUIRED: "Password is required",
  PASSWORD_TOO_SHORT: "Password must be at least 8 characters",
  PASSWORD_NEEDS_NUMBER: "Password must contain at least one number",
  TERMS_NOT_ACCEPTED: "Accept the Terms to continue",
} as const;

export { UserValidationMessage };
