import {
  type DocumentRoleValue,
  type NotificationTypeValue,
} from "@shared/index";
import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
// Model files, not the barrels: drizzle-kit loads models in Node (ADR-0005).
import { documentCommentThreadModel } from "../document-comments/document-comment-thread.model";
import { documentCommentModel } from "../document-comments/document-comment.model";
import { documentModel } from "../documents/document.model";
import { spaceModel } from "../spaces/space.model";
import { userModel } from "../users/user.model";

// A notification: ids only, no text of a comment, no title, no name or email
// (ADR-0021, decision 6). The right to read it is checked again at every
// read (decision 7), so a row outlives a lost access until the purger.
const notificationModel = pgTable(
  "notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => userModel.id, { onDelete: "cascade" }),
    // text with a check rather than a pg enum: a new type is one migration
    // that replaces the checks, with no ALTER TYPE.
    type: text("type").$type<NotificationTypeValue>().notNull(),
    documentId: uuid("document_id").references(() => documentModel.id, {
      onDelete: "cascade",
    }),
    spaceId: uuid("space_id").references(() => spaceModel.id, {
      onDelete: "cascade",
    }),
    actorId: uuid("actor_id").references(() => userModel.id, {
      onDelete: "set null",
    }),
    threadId: uuid("thread_id").references(
      () => documentCommentThreadModel.id,
      { onDelete: "cascade" },
    ),
    commentId: uuid("comment_id").references(() => documentCommentModel.id, {
      onDelete: "cascade",
    }),
    role: text("role").$type<DocumentRoleValue>(),
    // Replies merged into the row; 1 for every other type.
    count: integer("count").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .default(sql`clock_timestamp()`),
    // Equal to `created_at` until a reply merges into the row.
    lastAt: timestamp("last_at", { withTimezone: true })
      .notNull()
      .default(sql`clock_timestamp()`),
    // Read stays read: nothing sets it back to null.
    readAt: timestamp("read_at", { withTimezone: true }),
  },
  (table) => [
    // A page of the list and its cursor.
    index("notifications_user_last_at_index").on(
      table.userId,
      table.lastAt.desc(),
      table.id.desc(),
    ),
    // The unread count.
    index("notifications_user_unread_index")
      .on(table.userId)
      .where(sql`${table.readAt} is null`),
    // The atomic merge of replies (INSERT ... ON CONFLICT DO UPDATE).
    uniqueIndex("notifications_reply_merge_unique")
      .on(table.userId, table.threadId)
      .where(sql`${table.type} = 'comment-reply' and ${table.readAt} is null`),
    // One mention per comment and person: the producer is idempotent.
    uniqueIndex("notifications_mention_unique")
      .on(table.userId, table.commentId)
      .where(sql`${table.type} = 'mention'`),
    // The cascades and SET NULL without reading the table whole.
    index("notifications_document_id_index")
      .on(table.documentId)
      .where(sql`${table.documentId} is not null`),
    index("notifications_space_id_index")
      .on(table.spaceId)
      .where(sql`${table.spaceId} is not null`),
    index("notifications_thread_id_index")
      .on(table.threadId)
      .where(sql`${table.threadId} is not null`),
    index("notifications_comment_id_index")
      .on(table.commentId)
      .where(sql`${table.commentId} is not null`),
    index("notifications_actor_id_index")
      .on(table.actorId)
      .where(sql`${table.actorId} is not null`),
    // The purger.
    index("notifications_read_at_index")
      .on(table.readAt)
      .where(sql`${table.readAt} is not null`),
    index("notifications_unread_last_at_index")
      .on(table.lastAt)
      .where(sql`${table.readAt} is null`),
    check(
      "notifications_type_valid",
      sql`${table.type} in ('mention', 'comment-reply', 'document-access', 'space-access', 'document-restored')`,
    ),
    check(
      "notifications_role_valid",
      sql`${table.role} in ('viewer', 'editor')`,
    ),
    check("notifications_count_positive", sql`${table.count} >= 1`),
    // The shape of a row by its type (ADR-0021, decision 6); all else null.
    check(
      "notifications_shape_valid",
      sql`(
        (${table.type} = 'mention' and ${table.documentId} is not null and ${table.spaceId} is null and ${table.threadId} is not null and ${table.commentId} is not null and ${table.role} is null)
        or (${table.type} = 'comment-reply' and ${table.documentId} is not null and ${table.spaceId} is null and ${table.threadId} is not null and ${table.commentId} is null and ${table.role} is null)
        or (${table.type} = 'document-access' and ${table.documentId} is not null and ${table.spaceId} is null and ${table.threadId} is null and ${table.commentId} is null and ${table.role} is not null)
        or (${table.type} = 'space-access' and ${table.documentId} is null and ${table.spaceId} is not null and ${table.threadId} is null and ${table.commentId} is null and ${table.role} is not null)
        or (${table.type} = 'document-restored' and ${table.documentId} is not null and ${table.spaceId} is null and ${table.threadId} is null and ${table.commentId} is null and ${table.role} is null)
      )`,
    ),
  ],
);

export { notificationModel };
