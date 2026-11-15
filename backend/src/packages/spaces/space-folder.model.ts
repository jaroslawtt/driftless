import {
  index,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { spaceModel } from "./space.model";

// A folder of a space: one level, a label for grouping with no access of its
// own (ADR-0020, decision 2).
const spaceFolderModel = pgTable(
  "space_folders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    spaceId: uuid("space_id")
      .notNull()
      .references(() => spaceModel.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    // The target of documents' composite foreign key (folder_id, space_id):
    // a document's folder must lie in the document's space.
    unique("space_folders_id_space_id_unique").on(table.id, table.spaceId),
    index("space_folders_space_id_index").on(table.spaceId),
  ],
);

export { spaceFolderModel };
