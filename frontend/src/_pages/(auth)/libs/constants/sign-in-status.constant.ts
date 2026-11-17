// `/sign-in?status=password-changed`: where a done password reset leads
// (ADR-0024, decision 4). The sign-in page shows the matching sentence;
// nobody is signed in by the reset.
const SIGN_IN_STATUS_PARAMETER = "status";

const SignInStatus = {
  PASSWORD_CHANGED: "password-changed",
} as const;

const SIGN_IN_STATUS_MESSAGES = {
  [SignInStatus.PASSWORD_CHANGED]:
    "Password changed. Sign in with the new password.",
} as const satisfies Record<
  (typeof SignInStatus)[keyof typeof SignInStatus],
  string
>;

export { SIGN_IN_STATUS_MESSAGES, SIGN_IN_STATUS_PARAMETER, SignInStatus };
