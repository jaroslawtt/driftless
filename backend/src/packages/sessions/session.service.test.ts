import { afterEach, describe, expect, test } from "bun:test";
import { eq, inArray } from "drizzle-orm";
import { sessionModel } from "./session.model";
import { SessionRepository } from "./session.repository";
import { SessionService } from "./session.service";
import { sessionService } from "./sessions";
import { database } from "~/libs/packages/database/database";
import { token } from "~/libs/packages/token/token";
import { userModel } from "~/packages/users/user.model";
import { UserEntity, userRepository } from "~/packages/users/users";

// driftless_test is shared by every worktree: each test creates its own user
// and afterEach deletes those users by id; their sessions go with them
// through ON DELETE CASCADE.
const createdUserIds: string[] = [];

const createUserId = async (): Promise<string> => {
  const user = await userRepository.create(
    UserEntity.initializeNew({
      email: `session-${crypto.randomUUID()}@example.com`,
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

describe("sessionService", () => {
  test("create() stores the token's hash and findValid() finds it by the token", async () => {
    const userId = await createUserId();

    const created = await sessionService.create(userId);
    const found = await sessionService.findValid(created.token);

    expect(found?.toObject()).toEqual(created.session.toObject());
    expect(created.session.toNewObject().tokenHash).toBe(
      token.hash(created.token),
    );
  });

  test("findValid() ignores an unknown token", async () => {
    expect(await sessionService.findValid(token.generate())).toBeNull();
  });

  test("findValid() ignores an expired session", async () => {
    const userId = await createUserId();
    const created = await sessionService.create(userId);
    await database.client
      .update(sessionModel)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(sessionModel.id, created.session.toObject().id));

    expect(await sessionService.findValid(created.token)).toBeNull();
  });

  test("revoke() deletes the session, and a second revoke finds nothing", async () => {
    const userId = await createUserId();
    const created = await sessionService.create(userId);

    expect(await sessionService.revoke(created.token)).toBe(true);
    expect(await sessionService.findValid(created.token)).toBeNull();
    expect(await sessionService.revoke(created.token)).toBe(false);
  });

  test("revoke() tells the revocation listener the token's hash, once, only when a session was deleted (collaboration/05)", async () => {
    // An instance of its own: the barrel's carries the room registry's
    // listener for the whole test run.
    const service = new SessionService({
      sessionRepository: new SessionRepository(database.client),
      token,
    });
    const revoked: string[] = [];

    service.setRevocationListener({
      onSessionRevoked: (tokenHash) => {
        revoked.push(tokenHash);
      },
    });

    const { token: raw } = await service.create(await createUserId());

    await service.revoke(raw);
    await service.revoke(raw);

    expect(revoked).toEqual([token.hash(raw)]);
  });

  test("deleting the user deletes their sessions", async () => {
    const userId = await createUserId();
    const created = await sessionService.create(userId);

    await database.client.delete(userModel).where(eq(userModel.id, userId));

    const rows = await database.client
      .select({ id: sessionModel.id })
      .from(sessionModel)
      .where(eq(sessionModel.id, created.session.toObject().id));
    expect(rows).toHaveLength(0);
  });
});
