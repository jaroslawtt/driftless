// POST /account/password/setup for an account that already has a password:
// the mail would be of no use (ADR-0026, decision 5); the controller answers
// 409 `password-already-set`.
class PasswordAlreadySetError extends Error {
  public constructor() {
    super("Password already set");
    this.name = "PasswordAlreadySetError";
  }
}

export { PasswordAlreadySetError };
