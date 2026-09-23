// What the repository writes for a session: the token's hash, never the token.
type SessionNewObject = {
  expiresAt: Date;
  tokenHash: string;
  userId: string;
};

export { type SessionNewObject };
