type Constructor = {
  cause: unknown;
};

// Thrown by UserRepository.create when users_email_unique rejects the insert.
// The service maps it to 409 (ADR-0005); nothing above the repository needs to
// know the driver's error shape.
class UserEmailTakenError extends Error {
  public constructor({ cause }: Constructor) {
    super("A user with this email already exists.", { cause });
    this.name = "UserEmailTakenError";
  }
}

export { UserEmailTakenError };
