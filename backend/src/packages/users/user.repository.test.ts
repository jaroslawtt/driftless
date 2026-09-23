import { afterEach, describe, expect, test } from "bun:test";
import { inArray } from "drizzle-orm";
import { userModel } from "./user.model";
import { UserEntity, userRepository } from "./users";
import { database } from "~/libs/packages/database/database";

const PASSWORD_HASH = "$argon2id$v=19$m=65536,t=2,p=1$salt$hash";

// Other worktrees may run their tests against the same driftless_test at the
// same time, so each test uses its own random address and deletes only the
// rows it created instead of truncating the table.
const createdEmails: string[] = [];

const uniqueEmail = (): string => {
  const email = `user-${crypto.randomUUID()}@example.com`;
  createdEmails.push(email);

  return email;
};

const newUser = (email: string): UserEntity => {
  return UserEntity.initializeNew({
    email,
    fullName: "Ada Lovelace",
    passwordHash: PASSWORD_HASH,
  });
};

afterEach(async () => {
  const emails = createdEmails.splice(0);

  if (emails.length > 0) {
    await database.client
      .delete(userModel)
      .where(inArray(userModel.email, emails));
  }
});

describe("userRepository", () => {
  test("stores the email trimmed and lowercased", async () => {
    const email = uniqueEmail();

    const user = await userRepository.create(
      newUser(`  ${email.toUpperCase()}  `),
    );

    expect(user.toObject()).toEqual({
      id: expect.any(String),
      email,
      fullName: "Ada Lovelace",
    });
  });

  test("finds a user by the email written in another case", async () => {
    const email = uniqueEmail();
    const created = await userRepository.create(newUser(email));

    const found = await userRepository.findByEmail(` ${email.toUpperCase()} `);

    expect(found?.toObject()).toEqual(created.toObject());
    expect(found?.toNewObject().passwordHash).toBe(PASSWORD_HASH);
  });

  test("returns null for an email nobody registered", async () => {
    expect(await userRepository.findByEmail(uniqueEmail())).toBeNull();
  });

  test("a second create with the same email fails on the unique index", async () => {
    const email = uniqueEmail();
    await userRepository.create(newUser(email));

    const error = await userRepository
      .create(newUser(email.toUpperCase()))
      .then(
        () => null,
        (rejection: unknown) => rejection,
      );

    expect(error).toMatchObject({
      cause: { code: "23505", constraint_name: "users_email_unique" },
    });
  });
});
