import {
  NotificationLimit,
  type NotificationListQueryDto,
  type NotificationListResponseDto,
  type NotificationPreferencesResponseDto,
  type NotificationPreferencesUpdateRequestDto,
  type NotificationUnreadCountResponseDto,
} from "@shared/index";
import { z } from "zod";
import { NotificationError } from "./libs/exceptions/exceptions";
import { type NotificationDraft } from "./libs/types/types";
import { NotificationEntity } from "./notification.entity";
import { type NotificationRepository } from "./notification.repository";
import { type Database } from "~/libs/packages/database/database";
import { RateLimiter } from "~/libs/packages/rate-limiter/rate-limiter";

type Constructor = {
  database: Pick<Database, "transaction">;
  now?: () => number;
  repository: NotificationRepository;
};

class NotificationService {
  private readonly database: Constructor["database"];

  // Reads: the list and the count. Writes: read, read-all and PUT
  // preferences. The `mentionable` bucket is the comments package's.
  private readonly readLimiter: RateLimiter;

  private readonly repository: NotificationRepository;

  private readonly writeLimiter: RateLimiter;

  public constructor({ database, now = Date.now, repository }: Constructor) {
    this.database = database;
    this.repository = repository;
    this.readLimiter = new RateLimiter({
      limit: NotificationLimit.READS_PER_MINUTE,
      now,
      windowMs: 60_000,
    });
    this.writeLimiter = new RateLimiter({
      limit: NotificationLimit.WRITES_PER_MINUTE,
      now,
      windowMs: 60_000,
    });
  }

  // The page and `unreadCount` in one read-only REPEATABLE READ transaction,
  // so the bell and the list never differ (ADR-0021, decision 8). The rows
  // the caller may no longer read are in neither.
  public async list({
    query,
    userId,
  }: {
    query: NotificationListQueryDto;
    userId: string;
  }): Promise<NotificationListResponseDto> {
    this.takeRead(userId);

    return await this.database.transaction(
      async (executor) => {
        const rows = await this.repository.list(
          { before: query.before, limit: query.pageSize, userId },
          executor,
        );
        const unreadCount = await this.repository.countUnread(userId, executor);
        const page = rows.slice(0, query.pageSize);
        const last = page.at(-1);

        return {
          items: page.map((row) =>
            NotificationEntity.initialize(row).toObject(),
          ),
          nextCursor:
            rows.length > query.pageSize && last !== undefined
              ? last.cursor
              : null,
          unreadCount,
        };
      },
      { accessMode: "read only", isolationLevel: "repeatable read" },
    );
  }

  public async unreadCount(
    userId: string,
  ): Promise<NotificationUnreadCountResponseDto> {
    this.takeRead(userId);

    return { unreadCount: await this.repository.countUnread(userId) };
  }

  // A repeat on a read row writes nothing. Someone else's, a missing, a
  // hidden and a malformed id are the same refusal.
  public async markRead({
    id,
    userId,
  }: {
    id: string;
    userId: string;
  }): Promise<void> {
    this.takeWrite(userId);

    if (!z.guid().safeParse(id).success) {
      throw new NotificationError("not-found");
    }

    const row = await this.repository.findVisible({ id, userId });

    if (row === null) throw new NotificationError("not-found");

    if (row.readAt === null) await this.repository.markRead({ id, userId });
  }

  public async markAllRead(userId: string): Promise<void> {
    this.takeWrite(userId);
    await this.repository.markAllRead(userId);
  }

  public async getPreferences(
    userId: string,
  ): Promise<NotificationPreferencesResponseDto> {
    return { preferences: await this.repository.findPreferences(userId) };
  }

  public async updatePreferences({
    payload,
    userId,
  }: {
    payload: NotificationPreferencesUpdateRequestDto;
    userId: string;
  }): Promise<NotificationPreferencesResponseDto> {
    this.takeWrite(userId);

    return await this.database.transaction(async (executor) => {
      await this.repository.upsertPreferences(
        { items: payload.preferences, userId },
        executor,
      );

      return {
        preferences: await this.repository.findPreferences(userId, executor),
      };
    });
  }

  public async record({
    draft,
    userId,
  }: {
    draft: NotificationDraft;
    userId: string;
  }): Promise<boolean> {
    return (await this.recordMany({ draft, userIds: [userId] })).length > 0;
  }

  // The write path of the producers (ADR-0021, decisions 4 and 9). One
  // transaction: the users' locks in ascending key order first, then the
  // preferences (a type turned off makes no row), then the insert or the
  // merge, then the cap of 500 for each user a row was inserted for. A
  // failure loses the whole call; the producer logs it.
  //
  // Answers the users the draft reached: a row was made, merged, or (for a
  // mention) was already there. A user who turned the type off is not among
  // them. Access is the producer's to check before it calls (decision 4).
  public async recordMany({
    draft,
    userIds,
  }: {
    draft: NotificationDraft;
    userIds: readonly string[];
  }): Promise<string[]> {
    const unique = [...new Set(userIds)];

    if (unique.length === 0) return [];

    return await this.database.transaction(async (executor) => {
      await this.repository.lockUsers(unique, executor);

      const disabled = await this.repository.findDisabledUserIds(
        { type: draft.type, userIds: unique },
        executor,
      );
      const recipients = unique.filter((userId) => !disabled.has(userId));
      const written = await this.repository.insertForUsers(
        { draft, userIds: recipients },
        executor,
      );

      for (const { inserted, userId } of written) {
        if (inserted) await this.repository.evictOverLimit(userId, executor);
      }

      // A mention already stored is left as it is and is not returned by the
      // insert, but its recipient has it.
      return recipients;
    });
  }

  private takeRead(userId: string): void {
    if (!this.readLimiter.take(userId)) {
      throw new NotificationError(
        "rate-limited",
        this.readLimiter.retryAfterSeconds,
      );
    }
  }

  private takeWrite(userId: string): void {
    if (!this.writeLimiter.take(userId)) {
      throw new NotificationError(
        "rate-limited",
        this.writeLimiter.retryAfterSeconds,
      );
    }
  }
}

export { NotificationService };
