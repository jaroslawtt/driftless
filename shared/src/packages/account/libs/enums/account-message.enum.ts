const AccountMessage = {
  WRONG_PASSWORD: "The current password is incorrect",
  CURRENT_SESSION: "This is your current session. Use Sign out to end it.",
  SESSION_NOT_FOUND: "Session not found",
  INVALID_PASSWORD_PAYLOAD: "Invalid password payload",
  INVALID_PROFILE_PAYLOAD: "Invalid profile payload",
  INVALID_EMAIL_PAYLOAD: "Invalid email payload",
  SAME_EMAIL: "This is already the email of your account",
  INVALID_DELETE_PAYLOAD: "Invalid delete payload",
  EMAIL_MISMATCH: "This is not the email of your account",
  // A 429 of the account routes (ADR-0024, decision 7).
  RATE_LIMITED: "Too many attempts. Try again later.",
} as const;

export { AccountMessage };
