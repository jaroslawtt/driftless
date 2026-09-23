import { afterEach, describe, expect, test } from "bun:test";
import { inArray } from "drizzle-orm";
import { userModel } from "./user.model";
import { UserEmailTakenError, UserEntity, userRepository } from "./users";
import { database } from "~/libs/packages/database/database";

const PASSWORD_HASH = "$argon2id$v=19$m=65536,t=2,p=1$salt$hash";

// Other worktrees may run their tests against the same driftless_test at the
// same time, so each test uses its own random address and deletes only the
// rows it created, by the ids create() returned, instead of truncating the
// table. Deleting by id also cleans up after a normalization regression that
// stored the email in some other spelling.
const createdIds: string[] = [];

const uniqueEmail = (): string => {
  return `user-${crypto.randomUUID()}@example.com`;
};

const createUser = async (email: string): Promise<UserEntity> => {
  const user = await userRepository.create(
    UserEntity.initializeNew({
      email,
      fullName: "Ada Lovelace",
      passwordHash: PASSWORD_HASH,
    }),
  );
  createdIds.push(user.toObject().id);

  return user;
};

afterEach(async () => {
  const ids = createdIds.splice(0);

  if (ids.length > 0) {
    await database.client.delete(userModel).where(inArray(userModel.id, ids));
  }
});

describe("userRepository", () => {
  test("stores the email trimmed and lowercased", async () => {
    const email = uniqueEmail();

    const user = await createUser(`  ${email.toUpperCase()}  `);

    expect(user.toObject()).toEqual({
      id: expect.any(String),
      email,
      fullName: "Ada Lovelace",
    });
  });

  test("finds a user by the email written in another case", async () => {
    const email = uniqueEmail();
    const created = await createUser(email);

    const found = await userRepository.findByEmail(` ${email.toUpperCase()} `);

    expect(found?.toObject()).toEqual(created.toObject());
    expect(found?.toNewObject().passwordHash).toBe(PASSWORD_HASH);
  });

  test("returns null for an email nobody registered", async () => {
    expect(await userRepository.findByEmail(uniqueEmail())).toBeNull();
  });

  test("find() returns the user by id, and null for an unknown id", async () => {
    const created = await createUser(uniqueEmail());

    const found = await userRepository.find(created.toObject().id);

    expect(found?.toNewObject()).toEqual(created.toNewObject());
    expect(await userRepository.find(crypto.randomUUID())).toBeNull();
  });

  test("a second create with the same email throws UserEmailTakenError", async () => {
    const email = uniqueEmail();
    await createUser(email);

    const error = await createUser(email.toUpperCase()).then(
      () => null,
      (rejection: unknown) => rejection,
    );

    expect(error).toBeInstanceOf(UserEmailTakenError);
  });

  test("the database refuses an email that is not lowercase", async () => {
    const error = await database.client
      .insert(userModel)
      .values({
        email: `USER-${crypto.randomUUID()}@example.com`,
        fullName: "Ada Lovelace",
        passwordHash: PASSWORD_HASH,
      })
      .returning({ id: userModel.id })
      .then(
        (rows) => {
          // Without the constraint the row lands; afterEach still removes it.
          createdIds.push(...rows.map((row) => row.id));

          return null;
        },
        (rejection: unknown) => rejection,
      );

    expect(error).toMatchObject({
      cause: { code: "23514", constraint_name: "users_email_lowercase" },
    });
  });
});
