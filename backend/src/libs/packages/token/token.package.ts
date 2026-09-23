import { createHash, randomBytes } from "node:crypto";

const TOKEN_BYTES = 32;

// Session tokens (ADR-0005, decision 4). The raw token goes to the client and
// is never stored; the database keeps only hash(token). A token carries 256
// random bits, so a fast unsalted SHA-256 is enough: there is nothing to
// brute-force, unlike a password.
class Token {
  // base64url: no padding and no characters a cookie value would need to escape.
  public generate(): string {
    return randomBytes(TOKEN_BYTES).toString("base64url");
  }

  public hash(token: string): string {
    return createHash("sha256").update(token).digest("hex");
  }
}

export { Token };
