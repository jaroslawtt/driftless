// A reset link lives an hour and works once (ADR-0024, decision 4).
const PASSWORD_RESET_TOKEN_LIFETIME_MS = 60 * 60 * 1000;

// The frontend page of the link; the token goes after it in the fragment,
// `#token=`, which reaches neither a server log nor a Referer.
const RESET_PASSWORD_PATH = "/reset-password";

export { PASSWORD_RESET_TOKEN_LIFETIME_MS, RESET_PASSWORD_PATH };
