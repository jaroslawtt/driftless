import { index, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
// Model files, not barrels: drizzle-kit loads models in Node (ADR-0005).
import { userModel } from "../users/user.model";

// A space of documents, owned by one user (ADR-0020, decisions 2 and 3).
// Only the owner sees it until ticket 03 adds members. The documents that
// stand in it name it in `documents.space_id`.
const spaceModel = pgTable(
  "spaces",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => userModel.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    // For an owner's list and the cascade on user delete.
    index("spaces_owner_id_index").on(table.ownerId),
  ],
);

export { spaceModel };
