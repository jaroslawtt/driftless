import { and, eq, gt, inArray } from "drizzle-orm";
import { SessionEntity } from "./session.entity";
import { sessionModel } from "./session.model";
import { type IRepository } from "~/libs/interfaces/interfaces";
import { type DatabaseExecutor } from "~/libs/packages/database/database";

type FindValidParameters = {
  now: Date;
  tokenHash: string;
};

class SessionRepository implements Pick<IRepository<SessionEntity>, "create"> {
  private readonly client: DatabaseExecutor;

  public constructor(client: DatabaseExecutor) {
    this.client = client;
  }

  // `executor` lets the insert join a caller's transaction (sign-up creates
  // the user and the session together).
  public async create(
    session: SessionEntity,
    executor: DatabaseExecutor = this.client,
  ): Promise<SessionEntity> {
    const [row] = await executor
      .insert(sessionModel)
      .values(session.toNewObject())
      .returning();

    if (!row) {
      throw new Error("Inserting a session returned no row.");
    }

    return SessionEntity.initialize(row);
  }

  // Returns true when a session with this hash existed.
  public async deleteByTokenHash(tokenHash: string): Promise<boolean> {
    const rows = await this.client
      .delete(sessionModel)
      .where(eq(sessionModel.tokenHash, tokenHash))
      .returning({ id: sessionModel.id });

    return rows.length > 0;
  }

  // Deletes every session of the user and returns their token hashes: read
  // and deleted in one statement, so the caller can tell the revocation
  // listener after the commit (ADR-0024, decision 8). `executor` puts the
  // delete into the caller's transaction.
  public async deleteAllOfUser(
    userId: string,
    executor: DatabaseExecutor = this.client,
  ): Promise<string[]> {
    const rows = await executor
      .delete(sessionModel)
      .where(eq(sessionModel.userId, userId))
      .returning({ tokenHash: sessionModel.tokenHash });

    return rows.map((row) => row.tokenHash);
  }

  // A session whose expires_at has passed is not found; the row stays until
  // it is revoked or its user is deleted.
  public async findValidByTokenHash({
    now,
    tokenHash,
  }: FindValidParameters): Promise<null | SessionEntity> {
    const [row] = await this.client
      .select()
      .from(sessionModel)
      .where(
        and(
          eq(sessionModel.tokenHash, tokenHash),
          gt(sessionModel.expiresAt, now),
        ),
      )
      .limit(1);

    return row ? SessionEntity.initialize(row) : null;
  }

  // Of these hashes, the ones whose session exists and has not expired:
  // the room registry's periodic check of open connections (ADR-0010,
  // decision 10).
  public async findValidTokenHashes({
    now,
    tokenHashes,
  }: {
    now: Date;
    tokenHashes: readonly string[];
  }): Promise<Set<string>> {
    if (tokenHashes.length === 0) {
      return new Set();
    }

    const rows = await this.client
      .select({ tokenHash: sessionModel.tokenHash })
      .from(sessionModel)
      .where(
        and(
          inArray(sessionModel.tokenHash, [...tokenHashes]),
          gt(sessionModel.expiresAt, now),
        ),
      );

    return new Set(rows.map((row) => row.tokenHash));
  }
}

export { SessionRepository };
