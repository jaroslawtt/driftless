// The texts of the coded answers. They name no account and no address.
const GoogleSignInMessage = {
  ACCOUNT_CHANGED: "This account has changed. Sign in with Google again",
  ALREADY_LINKED: "This account is already connected to a Google account",
  EMAIL_UNVERIFIED: "Google has not verified this email address",
  GOOGLE_REJECTED: "Google sign-in was refused",
  GOOGLE_UNAVAILABLE: "Google is not available right now",
  IDENTITY_TAKEN: "This Google account is connected to another account",
  INVALID_PAYLOAD: "Invalid Google sign-in payload",
  LINK_EXPIRED: "This link no longer works. Sign in with Google again",
  LINK_REQUIRED: "An account with this email already exists",
  NOT_LINKED: "No Google account is connected to this account",
  NOT_FOUND: "Not found",
} as const;

export { GoogleSignInMessage };
