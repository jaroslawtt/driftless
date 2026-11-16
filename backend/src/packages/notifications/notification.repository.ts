import {
  DocumentRole,
  NOTIFICATION_TYPES,
  NotificationLimit,
  NotificationType,
  type NotificationTypeValue,
} from "@shared/index";
import {
  and,
  count,
  desc,
  eq,
  inArray,
  isNull,
  lt,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { documentMemberModel } from "../document-sharing/document-member.model";
import { documentModel } from "../documents/document.model";
import { spaceMemberModel } from "../spaces/space-member.model";
import { spaceModel } from "../spaces/space.model";
import { userModel } from "../users/user.model";
import {
  type NotificationDraft,
  type NotificationListRow,
} from "./libs/types/types";
import { notificationPreferenceModel as preferences } from "./notification-preference.model";
import { notificationModel as notifications } from "./notification.model";
import { type DatabaseExecutor } from "~/libs/packages/database/database";

const actor = alias(userModel, "actor");

// `last_at` as the cursor, with its microseconds, as the resolved comment
// pages' (document-comment.repository.ts).
const cursorColumn = sql<string>`to_char(${notifications.lastAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') || '_' || ${notifications.id}::text`;

const uuidArray = (ids: readonly string[]): SQL =>
  sql`array[${sql.join(
    ids.map((id) => sql`${id}::uuid`),
    sql`, `,
  )}]::uuid[]`;

// The right to read a row, checked again at every read (ADR-0021, decision
// 7), over the row joined to its document and space: a document item needs
// a document not in Trash (the owner's too) and the owner or a member; a
// space item the owner or a member. Roles do not matter: a member through a
// space is already in `document_members` (ADR-0020, decision 1).
const isVisibleTo = (userId: string): SQL =>
  sql`(
    (${notifications.documentId} is not null
      and ${documentModel.trashedAt} is null
      and (${documentModel.ownerId} = ${userId}
        or exists (
          select 1 from ${documentMemberModel}
          where ${documentMemberModel.documentId} = ${notifications.documentId}
            and ${documentMemberModel.userId} = ${userId}
        )))
    or (${notifications.spaceId} is not null
      and (${spaceModel.ownerId} = ${userId}
        or exists (
          select 1 from ${spaceMemberModel}
          where ${spaceMemberModel.spaceId} = ${notifications.spaceId}
            and ${spaceMemberModel.userId} = ${userId}
        )))
  )`;

// The columns a draft fills; every other one stays null.
const toColumns = (
  draft: NotificationDraft,
): {
  commentId: null | string;
  documentId: null | string;
  role: null | string;
  spaceId: null | string;
  threadId: null | string;
} => ({
  commentId: "commentId" in draft ? draft.commentId : null,
  documentId: "documentId" in draft ? draft.documentId : null,
  role: "role" in draft ? draft.role : null,
  spaceId: "spaceId" in draft ? draft.spaceId : null,
  threadId: "threadId" in draft ? draft.threadId : null,
});

class NotificationRepository {
  private readonly client: DatabaseExecutor;

  public constructor(client: DatabaseExecutor) {
    this.client = client;
  }

  // Unread rows of `userId` the user may read now. The same condition as
  // the list's, so the bell and the list never differ (ADR-0021, decision 7).
  public async countUnread(
    userId: string,
    executor: DatabaseExecutor = this.client,
  ): Promise<number> {
    const [row] = await executor
      .select({ value: count() })
      .from(notifications)
      .leftJoin(documentModel, eq(documentModel.id, notifications.documentId))
      .leftJoin(spaceModel, eq(spaceModel.id, notifications.spaceId))
      .where(
        and(
          eq(notifications.userId, userId),
          isNull(notifications.readAt),
          isVisibleTo(userId),
        ),
      );

    return row?.value ?? 0;
  }

  // The caller's visible rows, `(last_at, id)` descending, one row past the
  // page to tell whether another page follows. `before` is a cursor the
  // schema made.
  public async list(
    {
      before,
      limit,
      userId,
    }: { before: string | undefined; limit: number; userId: string },
    executor: DatabaseExecutor = this.client,
  ): Promise<NotificationListRow[]> {
    const [timestamp, id] = before?.split("_") ?? [];
    const rows = await executor
      .select({
        row: notifications,
        actorId: actor.id,
        actorName: actor.fullName,
        documentId: documentModel.id,
        documentTitle: documentModel.title,
        spaceId: spaceModel.id,
        spaceName: spaceModel.name,
        cursor: cursorColumn,
      })
      .from(notifications)
      .leftJoin(documentModel, eq(documentModel.id, notifications.documentId))
      .leftJoin(spaceModel, eq(spaceModel.id, notifications.spaceId))
      .leftJoin(actor, eq(actor.id, notifications.actorId))
      .where(
        and(
          eq(notifications.userId, userId),
          isVisibleTo(userId),
          timestamp === undefined || id === undefined
            ? undefined
            : sql`(${notifications.lastAt}, ${notifications.id}) < (${timestamp}::timestamptz, ${id}::uuid)`,
        ),
      )
      .orderBy(desc(notifications.lastAt), desc(notifications.id))
      .limit(limit + 1);

    return rows.map((row) => ({
      actor:
        row.actorId === null || row.actorName === null
          ? null
          : { id: row.actorId, fullName: row.actorName },
      cursor: row.cursor,
      document:
        row.documentId === null || row.documentTitle === null
          ? null
          : { id: row.documentId, title: row.documentTitle },
      row: row.row,
      space:
        row.spaceId === null || row.spaceName === null
          ? null
          : { id: row.spaceId, name: row.spaceName },
    }));
  }

  // Whether the caller's own row is there and readable, and when it was
  // read. Someone else's, a missing one and a hidden one are all `null`.
  public async findVisible(
    { id, userId }: { id: string; userId: string },
    executor: DatabaseExecutor = this.client,
  ): Promise<null | { readAt: Date | null }> {
    const [row] = await executor
      .select({ readAt: notifications.readAt })
      .from(notifications)
      .leftJoin(documentModel, eq(documentModel.id, notifications.documentId))
      .leftJoin(spaceModel, eq(spaceModel.id, notifications.spaceId))
      .where(
        and(
          eq(notifications.id, id),
          eq(notifications.userId, userId),
          isVisibleTo(userId),
        ),
      );

    return row ?? null;
  }

  // Read stays read: only an unread row is written.
  public async markRead(
    { id, userId }: { id: string; userId: string },
    executor: DatabaseExecutor = this.client,
  ): Promise<void> {
    await executor
      .update(notifications)
      .set({ readAt: sql`clock_timestamp()` })
      .where(
        and(
          eq(notifications.id, id),
          eq(notifications.userId, userId),
          isNull(notifications.readAt),
        ),
      );
  }

  // Every unread row of the caller, the hidden ones too (ADR-0021,
  // decision 8): they come back read.
  public async markAllRead(
    userId: string,
    executor: DatabaseExecutor = this.client,
  ): Promise<void> {
    await executor
      .update(notifications)
      .set({ readAt: sql`clock_timestamp()` })
      .where(
        and(eq(notifications.userId, userId), isNull(notifications.readAt)),
      );
  }

  public async findPreferences(
    userId: string,
    executor: DatabaseExecutor = this.client,
  ): Promise<{ inApp: boolean; type: NotificationTypeValue }[]> {
    const rows = await executor
      .select({ inApp: preferences.inApp, type: preferences.type })
      .from(preferences)
      .where(eq(preferences.userId, userId));
    const stored = new Map(rows.map(({ inApp, type }) => [type, inApp]));

    // No row means the type is on.
    return NOTIFICATION_TYPES.map((type) => ({
      inApp: stored.get(type) ?? true,
      type,
    }));
  }

  public async upsertPreferences(
    {
      items,
      userId,
    }: {
      items: { inApp: boolean; type: NotificationTypeValue }[];
      userId: string;
    },
    executor: DatabaseExecutor = this.client,
  ): Promise<void> {
    if (items.length === 0) return;

    await executor
      .insert(preferences)
      .values(items.map(({ inApp, type }) => ({ inApp, type, userId })))
      .onConflictDoUpdate({
        target: [preferences.userId, preferences.type],
        set: {
          inApp: sql`excluded.in_app`,
          updatedAt: sql`now()`,
        },
      });
  }

  // The users among `userIds` who turned `type` off.
  public async findDisabledUserIds(
    { type, userIds }: { type: NotificationTypeValue; userIds: string[] },
    executor: DatabaseExecutor = this.client,
  ): Promise<Set<string>> {
    if (userIds.length === 0) return new Set();

    const rows = await executor
      .select({ userId: preferences.userId })
      .from(preferences)
      .where(
        and(
          inArray(preferences.userId, userIds),
          eq(preferences.type, type),
          eq(preferences.inApp, false),
        ),
      );

    return new Set(rows.map(({ userId }) => userId));
  }

  // The authors of the thread's other comments who may read the document
  // now (ADR-0021, decision 4): not `actorId`, not a deleted user, and the
  // document not in Trash (the owner's either) with the author its owner or a
  // member. An owner who never wrote in the thread is not among them.
  public async findReplyRecipientIds(
    {
      actorId,
      documentId,
      threadId,
    }: { actorId: string; documentId: string; threadId: string },
    executor: DatabaseExecutor = this.client,
  ): Promise<string[]> {
    const rows = await executor.execute<{ user_id: string }>(sql`
      select distinct c.author_id as user_id
      from document_comment_threads t
      inner join document_comments c on c.thread_id = t.id
      inner join documents d on d.id = t.document_id
      where t.id = ${threadId}::uuid
        and t.document_id = ${documentId}::uuid
        and c.author_id is not null
        and c.author_id <> ${actorId}::uuid
        and d.trashed_at is null
        and (
          d.owner_id = c.author_id
          or exists (
            select 1 from document_members m
            where m.document_id = d.id and m.user_id = c.author_id
          )
        )
    `);

    return rows.map((row) => row.user_id);
  }

  // Of `userIds`, the ones who may read the document now: it is not in
  // Trash (the owner's either) and each is its owner or a member (a member
  // through a space is a member row). A mentioned user who lost access
  // since the comment was checked is dropped here (ADR-0021, decision 4).
  public async findReadableUserIds(
    { documentId, userIds }: { documentId: string; userIds: readonly string[] },
    executor: DatabaseExecutor = this.client,
  ): Promise<string[]> {
    if (userIds.length === 0) return [];

    const rows = await executor.execute<{ user_id: string }>(sql`
      select x.id as user_id
      from users x
      inner join documents d on d.id = ${documentId}::uuid
      where x.id = any(${uuidArray(userIds)})
        and d.trashed_at is null
        and (
          d.owner_id = x.id
          or exists (
            select 1 from document_members m
            where m.document_id = d.id and m.user_id = x.id
          )
        )
    `);

    return rows.map((row) => row.user_id);
  }

  // The members whose effective role is `editor`, not `actorId`, of a
  // document not in Trash (ADR-0021, decision 4). The owner is never a member
  // row; a viewer is not here.
  public async findEditorIds(
    { actorId, documentId }: { actorId: string; documentId: string },
    executor: DatabaseExecutor = this.client,
  ): Promise<string[]> {
    const rows = await executor
      .select({ userId: documentMemberModel.userId })
      .from(documentMemberModel)
      .innerJoin(
        documentModel,
        eq(documentModel.id, documentMemberModel.documentId),
      )
      .where(
        and(
          eq(documentMemberModel.documentId, documentId),
          eq(documentMemberModel.role, DocumentRole.EDITOR),
          sql`${documentMemberModel.userId} <> ${actorId}::uuid`,
          isNull(documentModel.trashedAt),
        ),
      );

    return rows.map((row) => row.userId);
  }

  // Takes the users' write locks in ascending order of the lock key, and
  // only then returns (ADR-0021, decision 9). The key, not the user id,
  // sets the order, so two users whose keys collide cannot make a cycle
  // either: every writer waits for the lowest key it lacks, and no other
  // lock is taken while it waits.
  public async lockUsers(
    userIds: readonly string[],
    executor: DatabaseExecutor = this.client,
  ): Promise<void> {
    if (userIds.length === 0) return;

    const keys = await executor.execute<{ key: string }>(sql`
      select key from (
        select hashtextextended('notifications:' || u::text, 0) as key
        from unnest(${uuidArray(userIds)}) as u
      ) as keys
      order by key
    `);

    for (const { key } of keys) {
      await executor.execute(sql`select pg_advisory_xact_lock(${key}::bigint)`);
    }
  }

  // Inserts the draft for every user in one statement. A reply merges into
  // the user's unread row of the thread (`count + 1`, `last_at`, the last
  // replier) by the partial unique index, a mention already there is left
  // as it is; both are one atomic INSERT ... ON CONFLICT, never a read
  // followed by a write. Answers each user a row was made or merged for;
  // `inserted` is false for a merge, which the cap does not count.
  public async insertForUsers(
    { draft, userIds }: { draft: NotificationDraft; userIds: string[] },
    executor: DatabaseExecutor = this.client,
  ): Promise<{ inserted: boolean; userId: string }[]> {
    if (userIds.length === 0) return [];

    const columns = toColumns(draft);
    const onConflict =
      draft.type === NotificationType.COMMENT_REPLY
        ? sql`on conflict (user_id, thread_id) where type = 'comment-reply' and read_at is null
            do update set count = notifications.count + 1,
              last_at = excluded.last_at,
              actor_id = excluded.actor_id`
        : draft.type === NotificationType.MENTION
          ? sql`on conflict (user_id, comment_id) where type = 'mention' do nothing`
          : sql``;
    // One clock reading for `created_at` and `last_at` of every row.
    const rows = await executor.execute<{ inserted: boolean; user_id: string }>(
      sql`
        insert into notifications
          (user_id, type, document_id, space_id, actor_id, thread_id, comment_id, role, created_at, last_at)
        select u, ${draft.type}, ${columns.documentId}::uuid, ${columns.spaceId}::uuid,
          ${draft.actorId}::uuid, ${columns.threadId}::uuid, ${columns.commentId}::uuid,
          ${columns.role}, clock.now, clock.now
        from unnest(${uuidArray(userIds)}) as u
        cross join (select clock_timestamp() as now) as clock
        ${onConflict}
        returning user_id, (xmax = 0) as inserted
      `,
    );

    return rows.map((row) => ({
      inserted: row.inserted,
      userId: row.user_id,
    }));
  }

  // Deletes what is over the cap, the oldest read rows first and then the
  // oldest unread ones (ADR-0021, decision 9). Under the user's lock.
  public async evictOverLimit(
    userId: string,
    executor: DatabaseExecutor = this.client,
  ): Promise<void> {
    await executor.execute(sql`
      delete from notifications
      where id in (
        select id from notifications
        where user_id = ${userId}
        order by (read_at is null), last_at, id
        limit greatest(
          (select count(*) from notifications where user_id = ${userId}) - ${NotificationLimit.PER_USER_MAX},
          0
        )
      )
    `);
  }

  // One batch of the retention purge (ADR-0021, decision 9): ids first,
  // FOR UPDATE SKIP LOCKED, then a DELETE of those ids under the same
  // condition. Not a single `DELETE ... IN (SELECT ... SKIP LOCKED LIMIT)`:
  // PostgreSQL may rerun that subquery, each rerun skipping the rows already
  // deleted, and the batch grows past its limit (see `deleteTrashedBefore`
  // of the documents repository).
  public async deleteExpired({
    limit,
    readCutoff,
    unreadCutoff,
  }: {
    limit: number;
    readCutoff: Date;
    unreadCutoff: Date;
  }): Promise<number> {
    const isExpired = or(
      lt(notifications.readAt, readCutoff),
      and(isNull(notifications.readAt), lt(notifications.lastAt, unreadCutoff)),
    );

    return await this.client.transaction(async (executor) => {
      const rows = await executor
        .select({ id: notifications.id })
        .from(notifications)
        .where(isExpired)
        .limit(limit)
        .for("update", { skipLocked: true });

      if (rows.length === 0) return 0;

      const deleted = await executor
        .delete(notifications)
        .where(
          and(
            inArray(
              notifications.id,
              rows.map(({ id }) => id),
            ),
            isExpired,
          ),
        )
        .returning({ id: notifications.id });

      return deleted.length;
    });
  }
}

export { NotificationRepository };
