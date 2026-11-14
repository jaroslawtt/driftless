import { type DocumentRoleValue } from "@shared/index";
import { sql } from "drizzle-orm";
import {
  check,
  bigint,
  index,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
// Model files, not the barrels: drizzle-kit loads models in Node and the
// barrels pull in the database client, which reads Bun.env (ADR-0005).
import { documentModel } from "../documents/document.model";
import { userModel } from "../users/user.model";

// A user who joined a document by its share link, with a role (ADR-0008,
// decision 3). The owner is never a member: joining one's own link writes
// nothing. Access is this row, not the link: disabling the link keeps it.
const documentMemberModel = pgTable(
  "document_members",
  {
    documentId: uuid("document_id")
      .notNull()
      .references(() => documentModel.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => userModel.id, { onDelete: "cascade" }),
    // text with a check rather than a pg enum: a new role is one migration
    // that replaces the check, with no ALTER TYPE.
    role: text("role").$type<DocumentRoleValue>().notNull(),
    historyFloor: bigint("history_floor", { mode: "number" })
      .notNull()
      .default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.documentId, table.userId] }),
    // For the member ids of GET /documents' default list (ADR-0013,
    // decision 7) and the cascade on user delete; the
    // primary key serves a document's members.
    index("document_members_user_id_index").on(table.userId),
    check(
      "document_members_role_valid",
      sql`${table.role} in ('viewer', 'editor')`,
    ),
  ],
);

export { documentMemberModel };
