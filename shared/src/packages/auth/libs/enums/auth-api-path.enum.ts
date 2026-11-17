const AuthApiPath = {
  ME: "/me",
  SIGN_IN: "/sign-in",
  SIGN_OUT: "/sign-out",
  SIGN_UP: "/sign-up",
  // Without a session (ADR-0024, decision 5).
  PASSWORD_RESET_REQUEST: "/password-reset/request",
  PASSWORD_RESET_CONFIRM: "/password-reset/confirm",
} as const;

export { AuthApiPath };
