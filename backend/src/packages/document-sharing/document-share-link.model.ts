import { type DocumentRoleValue } from "@shared/index";
import { sql } from "drizzle-orm";
import {
  check,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
// Model files, not the barrels: drizzle-kit loads models in Node and the
// barrels pull in the database client, which reads Bun.env (ADR-0005).
import { documentModel } from "../documents/document.model";

// A document's one share link (ADR-0008, decisions 1 and 4). The token is
// stored as is, not hashed, so the owner can copy the link again; the
// unique index finds it on join.
const documentShareLinkModel = pgTable(
  "document_share_links",
  {
    documentId: uuid("document_id")
      .primaryKey()
      .references(() => documentModel.id, { onDelete: "cascade" }),
    token: text("token").notNull(),
    // text with a check rather than a pg enum: a new role is one migration
    // that replaces the check, with no ALTER TYPE.
    role: text("role").$type<DocumentRoleValue>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("document_share_links_token_unique").on(table.token),
    check(
      "document_share_links_role_valid",
      sql`${table.role} in ('viewer', 'editor')`,
    ),
  ],
);

export { documentShareLinkModel };
