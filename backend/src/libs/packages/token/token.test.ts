import { createHash } from "node:crypto";
import { describe, expect, test } from "bun:test";
import { token } from "./token";

const TOKEN_BYTES = 32;

describe("token", () => {
  test("generate() returns 32 random bytes as base64url", () => {
    const value = token.generate();

    expect(value).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(Buffer.from(value, "base64url")).toHaveLength(TOKEN_BYTES);
  });

  test("generate() never repeats a token", () => {
    const values = new Set(Array.from({ length: 100 }, () => token.generate()));

    expect(values.size).toBe(100);
  });

  test("hash() is the hex SHA-256 of the token, not the token itself", () => {
    const value = token.generate();
    const hash = token.hash(value);

    expect(hash).toBe(createHash("sha256").update(value).digest("hex"));
    expect(hash).not.toBe(value);
    expect(token.hash(value)).toBe(hash);
  });
});
