import { type NotificationDto } from "@shared/index";
import { type NotificationListRow } from "./libs/types/types";

class NotificationEntity {
  private readonly value: NotificationListRow;

  private constructor(value: NotificationListRow) {
    this.value = value;
  }

  public static initialize(value: NotificationListRow): NotificationEntity {
    return new NotificationEntity(value);
  }

  // Never the text of a comment, never an email: the row holds ids, and the
  // title or name and the actor's name are read with the list.
  public toObject(): NotificationDto {
    const { actor, document, row, space } = this.value;

    return {
      id: row.id,
      type: row.type,
      actor,
      document,
      space,
      threadId: row.threadId,
      commentId: row.commentId,
      role: row.role,
      count: row.count,
      createdAt: row.createdAt.toISOString(),
      lastAt: row.lastAt.toISOString(),
      readAt: row.readAt?.toISOString() ?? null,
    };
  }
}

export { NotificationEntity };
