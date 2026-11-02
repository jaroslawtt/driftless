// Who the browser's session cookie belongs to, as the server read it from
// GET /auth/me (userSessionAction): the user's id and email, never the
// token. unavailable when it could not tell: no cookie, a 401, the backend
// down, an answer off the schema.
type SessionUserResult =
  | { status: "success"; userId: string; email: string }
  | { status: "unavailable" };

export { type SessionUserResult };
