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
} as const;

export { AccountApiPath };
