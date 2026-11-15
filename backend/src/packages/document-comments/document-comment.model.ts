import { sql } from "drizzle-orm";
import {
  check,
  index,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { userModel } from "../users/user.model";
import { documentCommentThreadModel } from "./document-comment-thread.model";

// One comment of a thread; the first by (created_at, id) is the thread's own.
// Deleted physically, edits keep no history (ADR-0019, "Модель данных").
const documentCommentModel = pgTable(
  "document_comments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    threadId: uuid("thread_id")
      .notNull()
      .references(() => documentCommentThreadModel.id, { onDelete: "cascade" }),
    authorId: uuid("author_id").references(() => userModel.id, {
      onDelete: "set null",
    }),
    body: text("body").notNull(),
    requestId: uuid("request_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    editedAt: timestamp("edited_at", { withTimezone: true }),
  },
  (table) => [
    index("document_comments_thread_index").on(
      table.threadId,
      table.createdAt,
      table.id,
    ),
    uniqueIndex("document_comments_request_unique").on(
      table.threadId,
      table.authorId,
      table.requestId,
    ),
    check(
      "document_comments_body_not_empty",
      sql`char_length(${table.body}) >= 1`,
    ),
  ],
);

export { documentCommentModel };
