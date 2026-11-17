// An unknown, expired or used reset token: one refusal for all three
// (ADR-0024, decision 5), answered 400 `invalid-token`.
class InvalidResetTokenError extends Error {
  public constructor() {
    super("Invalid password reset token");
    this.name = "InvalidResetTokenError";
  }
}

export { InvalidResetTokenError };
