// The current password the caller typed is not the account's. The controller
// answers 403 `wrong-password`, never 401, which the frontend reads as an
// expired session (ADR-0024, decision 5).
class WrongPasswordError extends Error {
  public constructor() {
    super("Wrong password");
    this.name = "WrongPasswordError";
  }
}

export { WrongPasswordError };
