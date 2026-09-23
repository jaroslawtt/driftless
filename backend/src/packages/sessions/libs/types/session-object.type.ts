// A saved session as the rest of the backend sees it: no token hash.
type SessionObject = {
  expiresAt: Date;
  id: string;
  userId: string;
};

export { type SessionObject };
