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
} as const;

export { AccountApiPath };
