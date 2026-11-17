// `/sign-in?status=password-changed`: where a done password reset leads
// (ADR-0024, decision 4); `?status=account-deleted`: where a deleted account
// leads (decision 12). The sign-in page shows the matching sentence; nobody
// is signed in by either.
const SIGN_IN_STATUS_PARAMETER = "status";

const SignInStatus = {
  PASSWORD_CHANGED: "password-changed",
  ACCOUNT_DELETED: "account-deleted",
} as const;

const SIGN_IN_STATUS_MESSAGES = {
  [SignInStatus.PASSWORD_CHANGED]:
    "Password changed. Sign in with the new password.",
  [SignInStatus.ACCOUNT_DELETED]:
    "Your account was deleted, with its documents and spaces.",
} as const satisfies Record<
  (typeof SignInStatus)[keyof typeof SignInStatus],
  string
>;

export { SIGN_IN_STATUS_MESSAGES, SIGN_IN_STATUS_PARAMETER, SignInStatus };
