import { type AccountAvatarType } from "@shared/index";
import { eq, sql } from "drizzle-orm";
import { userAvatarModel } from "./user-avatar.model";
import { type DatabaseExecutor } from "~/libs/packages/database/database";

type UserAvatarRow = typeof userAvatarModel.$inferSelect;

type NewUserAvatar = {
  contentType: AccountAvatarType;
  sha256: string;
  sizeBytes: number;
  storageKey: string;
  userId: string;
};

// The `user_avatars` rows (ADR-0024, decision 9). The files are the
// account package's; this knows only rows.
class UserAvatarRepository {
  private readonly client: DatabaseExecutor;

  public constructor(client: DatabaseExecutor) {
    this.client = client;
  }

  public async find(userId: string): Promise<null | UserAvatarRow> {
    const [row] = await this.client
      .select()
      .from(userAvatarModel)
      .where(eq(userAvatarModel.userId, userId))
      .limit(1);

    return row ?? null;
  }

  // The version of the user's avatar, null without one.
  public async findVersion(userId: string): Promise<null | number> {
    const [row] = await this.client
      .select({ version: userAvatarModel.version })
      .from(userAvatarModel)
      .where(eq(userAvatarModel.userId, userId))
      .limit(1);

    return row?.version ?? null;
  }

  // Serializes the writes of one user's avatar (an upload, a removal, the
  // account's deletion) until the caller's transaction ends, so the key a
  // writer reads is the key that goes, and two first uploads at once cannot
  // both think there was no file before.
  public async lock(userId: string, executor: DatabaseExecutor): Promise<void> {
    await executor.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`user-avatar:${userId}`}, 0))`,
    );
  }

  // The key of the user's file, null without an avatar.
  public async findStorageKey(
    userId: string,
    executor: DatabaseExecutor = this.client,
  ): Promise<null | string> {
    const [row] = await executor
      .select({ storageKey: userAvatarModel.storageKey })
      .from(userAvatarModel)
      .where(eq(userAvatarModel.userId, userId))
      .limit(1);

    return row?.storageKey ?? null;
  }

  // Inserts the user's avatar or replaces it, with a new version from the
  // sequence. Answers the new version and the key of the file it replaced
  // (null for a first avatar). Under `lock`: the old key is read by the
  // statement's snapshot, before its own write.
  public async upsert(
    avatar: NewUserAvatar,
    executor: DatabaseExecutor = this.client,
  ): Promise<{ previousStorageKey: null | string; version: number }> {
    const rows = await executor.execute<{
      previous_storage_key: null | string;
      version: number;
    }>(sql`
      with previous as (
        select storage_key from user_avatars
        where user_id = ${avatar.userId}::uuid
      )
      insert into user_avatars
        (user_id, storage_key, content_type, size_bytes, sha256, version,
          updated_at)
      values (
        ${avatar.userId}::uuid,
        ${avatar.storageKey}::uuid,
        ${avatar.contentType},
        ${avatar.sizeBytes},
        ${avatar.sha256},
        nextval('user_avatar_version_seq'),
        now()
      )
      on conflict (user_id) do update set
        storage_key = excluded.storage_key,
        content_type = excluded.content_type,
        size_bytes = excluded.size_bytes,
        sha256 = excluded.sha256,
        version = excluded.version,
        updated_at = excluded.updated_at
      returning
        version,
        (select storage_key from previous) as previous_storage_key
    `);
    const [row] = rows;

    if (row === undefined) {
      throw new Error("Writing an avatar returned no row.");
    }

    return {
      previousStorageKey: row.previous_storage_key,
      version: Number(row.version),
    };
  }

  // Deletes the user's avatar row and answers the key of its file, null
  // when there was none.
  public async delete(
    userId: string,
    executor: DatabaseExecutor = this.client,
  ): Promise<null | string> {
    const [row] = await executor
      .delete(userAvatarModel)
      .where(eq(userAvatarModel.userId, userId))
      .returning({ storageKey: userAvatarModel.storageKey });

    return row?.storageKey ?? null;
  }
}

export { type NewUserAvatar, UserAvatarRepository, type UserAvatarRow };
