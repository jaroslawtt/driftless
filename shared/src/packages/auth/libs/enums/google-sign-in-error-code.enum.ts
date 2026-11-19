// The coded refusals of the Google routes (ADR-0026, decision 5): the
// `/auth/google*` routes and, from tickets 03 and 04, `/account/google*`
// answer from this one list, so `identity-taken` and `already-linked` have no
// second copy. Each travels as `{ code, message }`.
const GoogleSignInErrorCode = {
  // 409 of POST /auth/google: the address belongs to an account with no
  // Google identity; the body also carries `linkToken` and `email`.
  LINK_REQUIRED: "link-required",
  // 422: Google did not say the address is verified.
  EMAIL_UNVERIFIED: "email-unverified",
  // 401: a signature, issuer, audience, nonce, expiry or code the provider
  // or the library refused; never says which.
  GOOGLE_REJECTED: "google-rejected",
  // 502: the provider could not be reached or answered nonsense.
  GOOGLE_UNAVAILABLE: "google-unavailable",
  // 409: the account already has a Google identity.
  ALREADY_LINKED: "already-linked",
  // 409: this Google subject belongs to another account.
  IDENTITY_TAKEN: "identity-taken",
  // 409 of POST /auth/google/link: the account of the pending link is gone
  // or its address changed.
  ACCOUNT_CHANGED: "account-changed",
  // 404: no such pending link for this caller.
  LINK_EXPIRED: "link-expired",
  // 409 of POST /account/google/disconnect: nothing to disconnect.
  NOT_LINKED: "not-linked",
} as const;

type GoogleSignInErrorCodeValue =
  (typeof GoogleSignInErrorCode)[keyof typeof GoogleSignInErrorCode];

export { GoogleSignInErrorCode, type GoogleSignInErrorCodeValue };
