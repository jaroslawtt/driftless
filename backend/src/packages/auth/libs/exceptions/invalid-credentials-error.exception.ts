// Thrown by AuthService.signIn for an unknown email and for a wrong password
// alike: the service does not say which, and the controller answers both with
// the same 401 (ADR-0005).
class InvalidCredentialsError extends Error {
  public constructor() {
    super("The email or the password is wrong.");
    this.name = "InvalidCredentialsError";
  }
}

export { InvalidCredentialsError };
