// The email typed to confirm a deletion is not the account's after
// normalization. The controller answers 422 `email-mismatch`; nothing is
// deleted (ADR-0024, decisions 5 and 11).
class EmailMismatchError extends Error {
  public constructor() {
    super("Email mismatch");
    this.name = "EmailMismatchError";
  }
}

export { EmailMismatchError };
