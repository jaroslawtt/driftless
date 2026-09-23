// What the backend answers to sign-up (and, from ticket 04, sign-in): the
// user and the session it opened. Only the Next server may see it — the token
// goes into an httpOnly cookie there (ADR-0005), and server actions hand the
// browser their own client DTO instead.
type AuthSessionResponseDto = {
  user: {
    id: string;
    email: string;
    fullName: string;
  };
  session: {
    token: string;
    // ISO 8601: JSON has no Date.
    expiresAt: string;
  };
};

export { type AuthSessionResponseDto };
