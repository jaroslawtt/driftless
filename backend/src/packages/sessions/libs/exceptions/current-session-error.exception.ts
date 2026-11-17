// The caller asked to revoke the session of the request itself: that one
// ends with the ordinary Sign out (ADR-0024, decision 5). The controller
// answers 409 `current-session`.
class CurrentSessionError extends Error {
  public constructor() {
    super("The current session cannot be revoked here");
    this.name = "CurrentSessionError";
  }
}

export { CurrentSessionError };
