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

// A user with access to a document: by its share link or the owner's change
// (`direct_role`, ADR-0008, decision 3) or as a member of its space
// (`space_role`, ADR-0020, decision 1). The owner is never a member: joining one's own link writes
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
    // The effective role: `editor` when either source says so, else `viewer`
    // (ADR-0020, decision 1). Every reader of access reads this column; the
    // check below keeps it in step with the two sources.
    // text with a check rather than a pg enum: a new role is one migration
    // that replaces the check, with no ALTER TYPE.
    role: text("role").$type<DocumentRoleValue>().notNull(),
    // The role the owner or the document's link gave (ADR-0008); NULL when
    // the user has none of their own.
    directRole: text("direct_role").$type<DocumentRoleValue>(),
    // The role of the user's membership in the document's space (ADR-0020);
    // NULL when the document is outside a space the user is a member of.
    spaceRole: text("space_role").$type<DocumentRoleValue>(),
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
    // Named after "document_members_role_valid" on purpose: PostgreSQL checks
    // constraints in name order, so a role outside the two roles is refused
    // by that one first.
    check(
      "document_members_direct_role_valid",
      sql`${table.directRole} in ('viewer', 'editor')`,
    ),
    check(
      "document_members_space_role_valid",
      sql`${table.spaceRole} in ('viewer', 'editor')`,
    ),
    check(
      "document_members_has_source",
      sql`${table.directRole} is not null or ${table.spaceRole} is not null`,
    ),
    check(
      "document_members_role_valid_sources",
      sql`${table.role} = case when 'editor' in (${table.directRole}, ${table.spaceRole}) then 'editor' else 'viewer' end`,
    ),
  ],
);

export { documentMemberModel };
