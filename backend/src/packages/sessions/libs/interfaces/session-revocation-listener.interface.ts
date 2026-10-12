// Told when a session is revoked (sign-out), so whatever holds open
// connections of that session closes them (ADR-0010, decision 10). The
// collaboration package's room registry implements it and is handed to
// SessionService in that package's barrel, so sessions never import
// collaboration. Only the token's SHA-256 leaves the service.
interface ISessionRevocationListener {
  onSessionRevoked(tokenHash: string): void;
}

export { type ISessionRevocationListener };
