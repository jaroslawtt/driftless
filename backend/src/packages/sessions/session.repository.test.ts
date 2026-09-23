import { afterEach, describe, expect, test } from "bun:test";
import { inArray } from "drizzle-orm";
import { SessionEntity } from "./session.entity";
import { SessionRepository } from "./session.repository";
import { database } from "~/libs/packages/database/database";
import { token } from "~/libs/packages/token/token";
import { userModel } from "~/packages/users/user.model";
import { UserEntity, userRepository } from "~/packages/users/users";

// driftless_test is shared by every worktree: each test creates its own user
// and afterEach deletes those users by id; their sessions go with them
// through ON DELETE CASCADE.
const createdUserIds: string[] = [];

const sessionRepository = new SessionRepository(database.client);

const createUserId = async (): Promise<string> => {
  const user = await userRepository.create(
    UserEntity.initializeNew({
      email: `session-repository-${crypto.randomUUID()}@example.com`,
      fullName: "Ada Lovelace",
      passwordHash: "$argon2id$v=19$m=65536,t=2,p=1$salt$hash",
    }),
  );
  const { id } = user.toObject();
  createdUserIds.push(id);

  return id;
};

afterEach(async () => {
  const ids = createdUserIds.splice(0);

  if (ids.length > 0) {
    await database.client.delete(userModel).where(inArray(userModel.id, ids));
  }
});

describe("SessionRepository.findValidByTokenHash", () => {
  // ADR-0005: a session is expired once expires_at <= now. The boundary is
  // pinned from both sides, so neither `gte` nor a shifted comparison passes.
  test("a session is valid until the millisecond before expires_at, not at it", async () => {
    const tokenHash = token.hash(token.generate());
    const created = await sessionRepository.create(
      SessionEntity.initializeNew({
        expiresAt: new Date(Date.now() + 60_000),
        tokenHash,
        userId: await createUserId(),
      }),
    );
    const { expiresAt } = created.toObject();

    const before = await sessionRepository.findValidByTokenHash({
      now: new Date(expiresAt.getTime() - 1),
      tokenHash,
    });
    const at = await sessionRepository.findValidByTokenHash({
      now: expiresAt,
      tokenHash,
    });

    expect(before?.toObject()).toEqual(created.toObject());
    expect(at).toBeNull();
  });
});
