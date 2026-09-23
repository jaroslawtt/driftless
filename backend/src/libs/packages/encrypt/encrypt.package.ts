type VerifyParameters = {
  hash: string;
  password: string;
};

// Password hashing over Bun's built-in argon2id (ADR-0005, decision 3). The
// hash string carries its own salt and cost parameters, so nothing else needs
// storing next to it.
class Encrypt {
  public async hash(password: string): Promise<string> {
    return await Bun.password.hash(password, { algorithm: "argon2id" });
  }

  public async verify({ hash, password }: VerifyParameters): Promise<boolean> {
    return await Bun.password.verify(password, hash, "argon2id");
  }
}

export { Encrypt };
