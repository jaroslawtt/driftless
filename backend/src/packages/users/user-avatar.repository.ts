import { type AccountAvatarType } from "@shared/index";
import { type SQL, and, eq, sql } from "drizzle-orm";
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

// Whether `a` and `b` (two different users) share a document not in Trash
// or a space now: both members of one document, one the owner and the other
// a member of it, both members of one space, or one the owner and the other
// a member of it. Two owners of one document or space are one user. One
// `exists` per case, each starting from a user's index (an OR inside one
// would read the whole member table): about 1 ms for two users with 2 000
// documents and 500 memberships each among 200 000 memberships (ticket
// account/08).
const sharesWith = (a: string, b: string): SQL => sql`(
  exists (
    select 1
    from document_members mine
    join document_members theirs
      on theirs.document_id = mine.document_id and theirs.user_id = ${b}::uuid
    join documents d on d.id = mine.document_id and d.trashed_at is null
    where mine.user_id = ${a}::uuid
  )
  or exists (
    select 1
    from document_members m
    join documents d on d.id = m.document_id and d.trashed_at is null
    where m.user_id = ${a}::uuid and d.owner_id = ${b}::uuid
  )
  or exists (
    select 1
    from document_members m
    join documents d on d.id = m.document_id and d.trashed_at is null
    where m.user_id = ${b}::uuid and d.owner_id = ${a}::uuid
  )
  or exists (
    select 1
    from space_members mine
    join space_members theirs
      on theirs.space_id = mine.space_id and theirs.user_id = ${b}::uuid
    where mine.user_id = ${a}::uuid
  )
  or exists (
    select 1
    from space_members m
    join spaces s on s.id = m.space_id
    where m.user_id = ${a}::uuid and s.owner_id = ${b}::uuid
  )
  or exists (
    select 1
    from space_members m
    join spaces s on s.id = m.space_id
    where m.user_id = ${b}::uuid and s.owner_id = ${a}::uuid
  )
)`;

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

  // The row of `userId`'s avatar when `viewerId` may see it now (ADR-0024,
  // decision 9): the user, and whoever shares a document not in Trash
  // (owner or member) or a space (owner or member) with them. Null for
  // anyone else and for a user with no avatar, so the two read alike.
  // A member of a space has a `document_members` row for each of its
  // documents, and the owner is never a member row (ADR-0008, ADR-0020).
  public async findVisible({
    userId,
    viewerId,
  }: {
    userId: string;
    viewerId: string;
  }): Promise<null | UserAvatarRow> {
    const [row] = await this.client
      .select()
      .from(userAvatarModel)
      .where(
        and(
          eq(userAvatarModel.userId, userId),
          userId === viewerId ? undefined : sharesWith(userId, viewerId),
        ),
      )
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
