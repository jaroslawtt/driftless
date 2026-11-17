const AuthMessage = {
  // The one answer of a reset request, whatever the address (ADR-0024,
  // decision 5): it never tells whether an account exists.
  PASSWORD_RESET_REQUESTED:
    "If an account exists for this address, we sent a link",
  PASSWORD_RESET_INVALID_TOKEN:
    "This link is invalid or has expired. Request a new one.",
  // A 429 of sign-in and of the reset routes (ADR-0024, decision 7).
  RATE_LIMITED: "Too many attempts. Try again later.",
} as const;

export { AuthMessage };
