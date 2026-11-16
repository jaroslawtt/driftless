import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  pgTable,
  primaryKey,
  uuid,
} from "drizzle-orm/pg-core";
import { userModel } from "../users/user.model";
import { documentCommentModel } from "./document-comment.model";

// A person a comment mentioned, with the range of the `@Name` in its body
// (ADR-0021, decision 5). The body stays plain text; the range is in code
// points. Replaced whole on an edit. `range_start`, not `start`: `end` is a
// reserved word.
const documentCommentMentionModel = pgTable(
  "document_comment_mentions",
  {
    commentId: uuid("comment_id")
      .notNull()
      .references(() => documentCommentModel.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => userModel.id, { onDelete: "cascade" }),
    rangeStart: integer("range_start").notNull(),
    rangeEnd: integer("range_end").notNull(),
  },
  (table) => [
    primaryKey({
      name: "document_comment_mentions_pkey",
      columns: [table.commentId, table.rangeStart],
    }),
    // The cascade of a deleted user.
    index("document_comment_mentions_user_index").on(table.userId),
    check(
      "document_comment_mentions_range",
      sql`${table.rangeStart} >= 0 and ${table.rangeEnd} > ${table.rangeStart} and ${table.rangeEnd} <= 2000`,
    ),
  ],
);

export { documentCommentMentionModel };
