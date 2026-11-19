// The texts of the coded answers. They name no account and no address.
const GoogleSignInMessage = {
  ALREADY_LINKED: "This account is already connected to a Google account",
  EMAIL_UNVERIFIED: "Google has not verified this email address",
  GOOGLE_REJECTED: "Google sign-in was refused",
  GOOGLE_UNAVAILABLE: "Google is not available right now",
  INVALID_PAYLOAD: "Invalid Google sign-in payload",
  LINK_REQUIRED: "An account with this email already exists",
  NOT_FOUND: "Not found",
} as const;

export { GoogleSignInMessage };
