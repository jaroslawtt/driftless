// What the repository writes for a session: the token's hash, never the token.
type SessionNewObject = {
  expiresAt: Date;
  tokenHash: string;
  // The browser's user agent, cut to 512 code points; null for none
  // (ADR-0024, decision 6).
  userAgent: null | string;
  userId: string;
};

export { type SessionNewObject };
