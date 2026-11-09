import { index, pgTable, timestamp, uuid } from "drizzle-orm/pg-core";
import { documentModel } from "../documents/document.model";
import { documentVersionModel } from "./document-version.model";
// Future restore preparation holds both selected and protective versions through
// this table. All reservation writes take the parent document lock first.
const documentVersionReservationModel = pgTable(
  "document_version_reservations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    documentId: uuid("document_id")
      .notNull()
      .references(() => documentModel.id, { onDelete: "cascade" }),
    versionId: uuid("version_id")
      .notNull()
      .references(() => documentVersionModel.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    index("document_version_reservations_version_index").on(table.versionId),
  ],
);
export { documentVersionReservationModel };
