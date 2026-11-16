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
import { spaceModel } from "./space.model";

// The one share link of a space (ADR-0020, decision 4), modelled on a
// document's (ADR-0008): the token is stored as is, so the owner can copy
// the link again.
const spaceShareLinkModel = pgTable(
  "space_share_links",
  {
    spaceId: uuid("space_id")
      .primaryKey()
      .references(() => spaceModel.id, { onDelete: "cascade" }),
    token: text("token").notNull(),
    role: text("role").$type<DocumentRoleValue>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("space_share_links_token_index").on(table.token),
    check(
      "space_share_links_role_valid",
      sql`${table.role} in ('viewer', 'editor')`,
    ),
  ],
);

export { spaceShareLinkModel };
