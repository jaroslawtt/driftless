type VerifyParameters = {
  hash: string;
  password: string;
};

// Bun's code for a stored value it cannot parse as a hash of the algorithm.
const INVALID_ENCODING = "PASSWORD_INVALID_ENCODING";

const isInvalidEncoding = (error: unknown): boolean => {
  return (
    error instanceof Error && "code" in error && error.code === INVALID_ENCODING
  );
};

// Password hashing over Bun's built-in argon2id (ADR-0005, decision 3). The
// hash string carries its own salt and cost parameters, so nothing else needs
// storing next to it.
class Encrypt {
  // Rejects an empty password (Bun throws ERR_INVALID_ARG_TYPE); the shared
  // sign-up schema never lets one through.
  public async hash(password: string): Promise<string> {
    return await Bun.password.hash(password, { algorithm: "argon2id" });
  }

  // A stored value that is not an argon2id hash matches no password, so it
  // yields false rather than an error; anything else Bun throws propagates.
  public async verify({ hash, password }: VerifyParameters): Promise<boolean> {
    try {
      return await Bun.password.verify(password, hash, "argon2id");
    } catch (error) {
      if (isInvalidEncoding(error)) {
        return false;
      }

      throw error;
    }
  }
}

export { Encrypt };
