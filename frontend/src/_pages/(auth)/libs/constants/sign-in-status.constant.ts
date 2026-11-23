import { PRODUCT_NAME } from "@shared/index";
import { GoogleSignInStatus } from "~/packages/google-sign-in/google-sign-in";

// `/sign-in?status=password-changed`: where a done password reset leads
// (ADR-0024, decision 4); `?status=account-deleted`: where a deleted account
// leads (decision 12); the `google-*` ones are where a Google sign-in that
// did not end in a session leads (ADR-0026, decision 11). The sign-in page
// shows the matching sentence; nobody is signed in by any of them.
const SIGN_IN_STATUS_PARAMETER = "status";

const SignInStatus = {
  PASSWORD_CHANGED: "password-changed",
  ACCOUNT_DELETED: "account-deleted",
  GOOGLE_FAILED: GoogleSignInStatus.FAILED,
  GOOGLE_CANCELLED: GoogleSignInStatus.CANCELLED,
  GOOGLE_UNAVAILABLE: GoogleSignInStatus.UNAVAILABLE,
  GOOGLE_EMAIL_UNVERIFIED: GoogleSignInStatus.EMAIL_UNVERIFIED,
  GOOGLE_ALREADY_LINKED: GoogleSignInStatus.ALREADY_LINKED,
  GOOGLE_IDENTITY_TAKEN: GoogleSignInStatus.IDENTITY_TAKEN,
  GOOGLE_LINK_EXPIRED: GoogleSignInStatus.LINK_EXPIRED,
} as const;

// None names the cause in more detail than the person needs.
const SIGN_IN_STATUS_MESSAGES = {
  [SignInStatus.PASSWORD_CHANGED]:
    "Password changed. Sign in with the new password.",
  [SignInStatus.ACCOUNT_DELETED]:
    "Your account was deleted, with its documents and spaces.",
  [SignInStatus.GOOGLE_FAILED]:
    "Google sign-in didn't work. Try again, or sign in with your email.",
  [SignInStatus.GOOGLE_CANCELLED]: "Google sign-in was canceled.",
  [SignInStatus.GOOGLE_UNAVAILABLE]:
    "Google sign-in isn't available right now. Sign in with your email.",
  [SignInStatus.GOOGLE_EMAIL_UNVERIFIED]:
    "Google hasn't verified this email address, so it can't be used to sign in.",
  [SignInStatus.GOOGLE_ALREADY_LINKED]:
    "This account is already connected to a different Google account. Sign in with that one, or with your password.",
  [SignInStatus.GOOGLE_IDENTITY_TAKEN]: `This Google account is connected to a different ${PRODUCT_NAME} account. Sign in with that account instead.`,
  [SignInStatus.GOOGLE_LINK_EXPIRED]:
    "That request expired. Start again with Continue with Google.",
} as const satisfies Record<
  (typeof SignInStatus)[keyof typeof SignInStatus],
  string
>;

export { SIGN_IN_STATUS_MESSAGES, SIGN_IN_STATUS_PARAMETER, SignInStatus };
