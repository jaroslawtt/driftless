import { describe, expect, test } from "bun:test";
import { encrypt } from "./encrypt";

const PASSWORD = "correct horse 1";

describe("encrypt", () => {
  test("hashes with argon2id and never returns the password itself", async () => {
    const hash = await encrypt.hash(PASSWORD);

    expect(hash.startsWith("$argon2id$")).toBe(true);
    expect(hash).not.toContain(PASSWORD);
  });

  test("verify accepts the password the hash was made from", async () => {
    const hash = await encrypt.hash(PASSWORD);

    expect(await encrypt.verify({ password: PASSWORD, hash })).toBe(true);
  });

  test("verify rejects a different password", async () => {
    const hash = await encrypt.hash(PASSWORD);

    expect(await encrypt.verify({ password: "correct horse 2", hash })).toBe(
      false,
    );
  });

  test("verify returns false for a stored value that is not an argon2id hash", async () => {
    for (const hash of [
      "not-a-hash",
      "$argon2id$garbage",
      "$2b$10$abcdefghijklmnopqrstuuABCDEFGHIJKLMNOPQRSTUVWXYZ0123",
    ]) {
      expect(await encrypt.verify({ password: PASSWORD, hash })).toBe(false);
    }
  });

  test("hash refuses an empty password", () => {
    expect(encrypt.hash("")).rejects.toThrow();
  });
});
