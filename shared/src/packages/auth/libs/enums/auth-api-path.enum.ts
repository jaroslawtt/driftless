const AuthApiPath = {
  ME: "/me",
  SIGN_IN: "/sign-in",
  SIGN_OUT: "/sign-out",
  SIGN_UP: "/sign-up",
  // Without a session (ADR-0024, decision 5).
  PASSWORD_RESET_REQUEST: "/password-reset/request",
  PASSWORD_RESET_CONFIRM: "/password-reset/confirm",
  // Google sign-in (ADR-0026, decision 5). GET answers `{ enabled }`; POST
  // takes the code the frontend received; the authorization route starts the
  // flow. No session.
  GOOGLE: "/google",
  GOOGLE_AUTHORIZATION: "/google/authorization",
  // Links Google to the account a pending link names, by its password.
  GOOGLE_LINK: "/google/link",
} as const;

export { AuthApiPath };
