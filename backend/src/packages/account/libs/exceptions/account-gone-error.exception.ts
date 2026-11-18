// The session was valid when the request began, but the account is gone by
// the time the service reads it: another request (a second deletion at the
// same moment) deleted it. The controller answers 401 as the session plugin
// does for a session that no longer exists, never 403 `wrong-password`, which
// would tell the client its typed password was wrong (ticket account/09).
class AccountGoneError extends Error {
  public constructor() {
    super("Account gone");
    this.name = "AccountGoneError";
  }
}

export { AccountGoneError };
