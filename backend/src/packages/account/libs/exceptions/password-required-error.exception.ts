// The route needs the account's password and the account has none (it signs in
// with Google only). Nothing is written; the controller answers 409
// `password-required` (ADR-0026, decision 5).
class PasswordRequiredError extends Error {
  public constructor() {
    super("Password required");
    this.name = "PasswordRequiredError";
  }
}

export { PasswordRequiredError };
