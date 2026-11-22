// Routes of the account controller, under ApiPath.ACCOUNT (ADR-0024,
// decision 5). All need a session and act only on the caller's own account.
const AccountApiPath = {
  PASSWORD: "/password",
  PROFILE: "/profile",
  EMAIL: "/email",
  SESSIONS: "/sessions",
  // A pattern: `:sessionId` is one path segment.
  SESSION: "/sessions/:sessionId",
  SESSIONS_REVOKE_OTHERS: "/sessions/revoke-others",
  // What a deletion takes with it, then the deletion itself (ADR-0024,
  // decision 11). A POST, not a DELETE with a body: some proxies drop it.
  DELETION_SUMMARY: "/deletion-summary",
  DELETE: "/delete",
  // The caller's own avatar (ADR-0024, decision 9): PUT with the picture's
  // bytes as the body, DELETE to remove it.
  AVATAR: "/avatar",
  // Set a password for an account that has none, by mail (ADR-0026,
  // decision 5): the same token table as the reset, confirmed by the
  // existing POST /auth/password-reset/confirm.
  PASSWORD_SETUP: "/password/setup",
  // The Google identity in the settings (ADR-0026, decisions 5 and 6): the
  // state, then pending (the code exchange), the link by the password, and
  // the disconnect. A POST, not a DELETE with a body, as /delete.
  GOOGLE: "/google",
  GOOGLE_PENDING: "/google/pending",
  GOOGLE_DISCONNECT: "/google/disconnect",
  // The caller's own published pages (ADR-0029, decision 16).
  PUBLICATIONS: "/publications",
} as const;

export { AccountApiPath };
