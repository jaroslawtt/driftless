import { and, desc, eq, gt, inArray, ne, sql } from "drizzle-orm";
import { SessionEntity } from "./session.entity";
import { sessionModel } from "./session.model";
import { type IRepository } from "~/libs/interfaces/interfaces";
import { type DatabaseExecutor } from "~/libs/packages/database/database";

type FindValidParameters = {
  now: Date;
  tokenHash: string;
};

// A session as the user's list shows it (ADR-0024, decision 6): never the
// token's hash. `lastUsedAt` is created_at for a session never used since the
// column existed.
type SessionListRow = {
  createdAt: Date;
  id: string;
  lastUsedAt: Date;
  userAgent: null | string;
};

// A revoked session: its hash for the revocation listener, and whether it had
// not yet expired (an expired one ended long ago for the user).
type RevokedSessionRow = {
  expiresAt: Date;
  tokenHash: string;
};

// How often a session's last use is written at most (ADR-0024, decision 6).
const LAST_USED_INTERVAL = sql`interval '5 minutes'`;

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
    // A new session is in use from its first moment: sign-in and sign-up.
    const [row] = await executor
      .insert(sessionModel)
      .values({ ...session.toNewObject(), lastUsedAt: sql`now()` })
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

  // Deletes one session of this user, unless it is `exceptId` (the caller's
  // own), and returns its hash; null when no such session of the user exists.
  public async deleteOfUser({
    exceptId,
    id,
    userId,
  }: {
    exceptId: string;
    id: string;
    userId: string;
  }): Promise<null | RevokedSessionRow> {
    const [row] = await this.client
      .delete(sessionModel)
      .where(
        and(
          eq(sessionModel.id, id),
          eq(sessionModel.userId, userId),
          ne(sessionModel.id, exceptId),
        ),
      )
      .returning({
        expiresAt: sessionModel.expiresAt,
        tokenHash: sessionModel.tokenHash,
      });

    return row ?? null;
  }

  // Deletes every session of the user but `exceptId` (the caller's own), the
  // expired ones too, and returns them, read and deleted in one statement
  // (ADR-0024, decision 8). `executor` puts the delete into the caller's
  // transaction (a password change).
  public async deleteOthersOfUser(
    { exceptId, userId }: { exceptId: string; userId: string },
    executor: DatabaseExecutor = this.client,
  ): Promise<RevokedSessionRow[]> {
    return await executor
      .delete(sessionModel)
      .where(
        and(eq(sessionModel.userId, userId), ne(sessionModel.id, exceptId)),
      )
      .returning({
        expiresAt: sessionModel.expiresAt,
        tokenHash: sessionModel.tokenHash,
      });
  }

  // The user's unexpired sessions, the most recently used first; no hash.
  public async findValidOfUser({
    now,
    userId,
  }: {
    now: Date;
    userId: string;
  }): Promise<SessionListRow[]> {
    const lastUsedAt = sql<Date>`coalesce(${sessionModel.lastUsedAt}, ${sessionModel.createdAt})`;
    const rows = await this.client
      .select({
        createdAt: sessionModel.createdAt,
        id: sessionModel.id,
        lastUsedAt: lastUsedAt.mapWith(sessionModel.createdAt),
        userAgent: sessionModel.userAgent,
      })
      .from(sessionModel)
      .where(
        and(eq(sessionModel.userId, userId), gt(sessionModel.expiresAt, now)),
      )
      .orderBy(desc(lastUsedAt), desc(sessionModel.id));

    return rows;
  }

  // Writes the session's last use unless it was written in the last 5
  // minutes: one conditional UPDATE, so a burst of requests writes once
  // (ADR-0024, decision 6). True when it wrote.
  public async touch(id: string): Promise<boolean> {
    const rows = await this.client
      .update(sessionModel)
      .set({ lastUsedAt: sql`now()` })
      .where(
        and(
          eq(sessionModel.id, id),
          sql`(${sessionModel.lastUsedAt} is null or ${sessionModel.lastUsedAt} < now() - ${LAST_USED_INTERVAL})`,
        ),
      )
      .returning({ id: sessionModel.id });

    return rows.length > 0;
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
export { type RevokedSessionRow, type SessionListRow };
