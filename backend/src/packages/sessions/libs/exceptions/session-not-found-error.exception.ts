// No unexpired session of the caller has this id: another user's, an unknown
// and an expired one alike (ADR-0024, decision 8). The controller answers 404.
class SessionNotFoundError extends Error {
  public constructor() {
    super("Session not found");
    this.name = "SessionNotFoundError";
  }
}

export { SessionNotFoundError };
