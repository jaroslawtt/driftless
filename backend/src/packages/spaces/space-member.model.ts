import { type DocumentRoleValue } from "@shared/index";
import { sql } from "drizzle-orm";
import {
  check,
  index,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
// Model files, not barrels: drizzle-kit loads models in Node (ADR-0005).
import { userModel } from "../users/user.model";
import { spaceModel } from "./space.model";

// A user who joined a space by its link (ADR-0020, decision 4). The owner is
// never a member. The row is what gives the user the space's documents: the
// recompute writes `document_members.space_role` from it.
const spaceMemberModel = pgTable(
  "space_members",
  {
    spaceId: uuid("space_id")
      .notNull()
      .references(() => spaceModel.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => userModel.id, { onDelete: "cascade" }),
    role: text("role").$type<DocumentRoleValue>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.spaceId, table.userId] }),
    // The spaces a user belongs to, and the cascade on user delete.
    index("space_members_user_id_index").on(table.userId),
    check(
      "space_members_role_valid",
      sql`${table.role} in ('viewer', 'editor')`,
    ),
  ],
);

export { spaceMemberModel };
