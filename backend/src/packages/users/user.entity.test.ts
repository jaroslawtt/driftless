import { describe, expect, test } from "bun:test";
import { UserEntity } from "./user.entity";

const SAVED_USER = {
  id: "3f1c2b8e-8f3a-4d2e-9b7a-1c2d3e4f5a6b",
  email: "ada@example.com",
  fullName: "Ada Lovelace",
  passwordHash: "$argon2id$v=19$m=65536,t=2,p=1$salt$hash",
  createdAt: new Date("2026-09-23T10:00:00Z"),
  updatedAt: new Date("2026-09-23T10:00:00Z"),
};

describe("UserEntity", () => {
  test("toObject() exposes id, email and full name, not the password hash", () => {
    const object = UserEntity.initialize(SAVED_USER).toObject();

    expect(object).toEqual({
      id: SAVED_USER.id,
      email: SAVED_USER.email,
      fullName: SAVED_USER.fullName,
    });
    expect(Object.keys(object)).not.toContain("passwordHash");
    expect(JSON.stringify(object)).not.toContain(SAVED_USER.passwordHash);
  });

  test("toNewObject() carries the password hash for the service", () => {
    expect(UserEntity.initialize(SAVED_USER).toNewObject()).toEqual({
      email: SAVED_USER.email,
      fullName: SAVED_USER.fullName,
      passwordHash: SAVED_USER.passwordHash,
    });
  });

  test("getPasswordHash() returns the stored hash for the sign-in check", () => {
    expect(UserEntity.initialize(SAVED_USER).getPasswordHash()).toBe(
      SAVED_USER.passwordHash,
    );
  });

  test("an account with no password says so and never answers a hash", () => {
    const user = UserEntity.initialize({ ...SAVED_USER, passwordHash: null });

    expect(user.hasPassword()).toBe(false);
    expect(user.getPasswordHash()).toBeNull();
    expect(user.toNewObject().passwordHash).toBeNull();
    expect(UserEntity.initialize(SAVED_USER).hasPassword()).toBe(true);
  });

  test("toObject() refuses an entity that was never saved", () => {
    const entity = UserEntity.initializeNew({
      email: SAVED_USER.email,
      fullName: SAVED_USER.fullName,
      passwordHash: SAVED_USER.passwordHash,
    });

    expect(() => entity.toObject()).toThrow();
  });
});
