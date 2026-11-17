const AccountMessage = {
  WRONG_PASSWORD: "The current password is incorrect",
  CURRENT_SESSION: "This is your current session. Use Sign out to end it.",
  SESSION_NOT_FOUND: "Session not found",
  INVALID_PASSWORD_PAYLOAD: "Invalid password payload",
  // A 429 of the account routes (ADR-0024, decision 7).
  RATE_LIMITED: "Too many attempts. Try again later.",
} as const;

export { AccountMessage };
