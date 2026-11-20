// The flow cookie (ADR-0026, decision 11): what `start` keeps for `callback`.
// Path-scoped to the two handlers, 10 minutes, deleted by `callback` whatever
// the outcome.
const GOOGLE_OAUTH_COOKIE_NAME = "google-oauth";
const GOOGLE_OAUTH_COOKIE_PATH = "/api/auth/google";

// The pending link a 409 `link-required` left: the backend's token and the
// Google address, read by the link screen and the forgot-password page.
const GOOGLE_LINK_COOKIE_NAME = "google-link";
const GOOGLE_LINK_COOKIE_PATH = "/";

const GOOGLE_COOKIE_MAX_AGE_SECONDS = 10 * 60;

// The browser's way into the flow: a plain link, since the handler answers
// with a redirect to Google.
const GOOGLE_START_PATH = "/api/auth/google/start";

// `?source=google-link` on /forgot-password: the address of the pending link
// is the field's default (ADR-0026, decision 11).
const GOOGLE_LINK_SOURCE = "google-link";
const FORGOT_PASSWORD_SOURCE_PARAMETER = "source";

const GoogleFlowIntent = {
  SIGN_IN: "sign-in",
  LINK: "link",
} as const;

// The query key and the only value of `start` that makes a settings link
// (ADR-0026, decision 11); anything else is a plain sign-in.
const GOOGLE_INTENT_PARAMETER = "intent";

// `/settings?google=` values the link flow returns with (ADR-0026,
// decision 11). The settings page owns their texts.
const GOOGLE_SETTINGS_PARAMETER = "google";
const GoogleSettingsStatus = {
  CONFIRM: "confirm",
  FAILED: "failed",
  CANCELLED: "cancelled",
  UNAVAILABLE: "unavailable",
  EMAIL_UNVERIFIED: "email-unverified",
  ALREADY_LINKED: "already-linked",
  IDENTITY_TAKEN: "identity-taken",
} as const;

// The `/sign-in?status=` values a Google sign-in that did not end in a
// session leads to (ADR-0026, decision 11). The sign-in page owns their texts.
const GoogleSignInStatus = {
  FAILED: "google-failed",
  CANCELLED: "google-cancelled",
  UNAVAILABLE: "google-unavailable",
  EMAIL_UNVERIFIED: "google-email-unverified",
  ALREADY_LINKED: "google-already-linked",
  IDENTITY_TAKEN: "google-identity-taken",
  LINK_EXPIRED: "google-link-expired",
} as const;

export {
  FORGOT_PASSWORD_SOURCE_PARAMETER,
  GOOGLE_COOKIE_MAX_AGE_SECONDS,
  GOOGLE_INTENT_PARAMETER,
  GOOGLE_LINK_COOKIE_NAME,
  GOOGLE_LINK_COOKIE_PATH,
  GOOGLE_LINK_SOURCE,
  GOOGLE_OAUTH_COOKIE_NAME,
  GOOGLE_OAUTH_COOKIE_PATH,
  GOOGLE_SETTINGS_PARAMETER,
  GOOGLE_START_PATH,
  GoogleFlowIntent,
  GoogleSettingsStatus,
  GoogleSignInStatus,
};
