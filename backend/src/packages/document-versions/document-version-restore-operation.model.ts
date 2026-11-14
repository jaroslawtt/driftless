import { sql } from "drizzle-orm";
import {
  check,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { documentModel } from "../documents/document.model";
import { userModel } from "../users/user.model";

// The stored result of a completed restore (ADR-0017, decision 5, steps 2
// and 6): a retry with the same operation id and payload gets it back, the
// same id with another payload is a conflict. Written in the restore's own
// transaction, kept seven days (pruned when the document's next restore
// is stored). `versionId` and the version ids in the result name rows that
// may be deleted later, so they are plain ids, not references.
const documentVersionRestoreOperationModel = pgTable(
  "document_version_restore_operations",
  {
    documentId: uuid("document_id")
      .notNull()
      .references(() => documentModel.id, { onDelete: "cascade" }),
    operationId: uuid("operation_id").notNull(),
    initiatorId: uuid("initiator_id").references(() => userModel.id, {
      onDelete: "set null",
    }),
    payloadHash: text("payload_hash").notNull(),
    outcome: text("outcome").$type<"already-current" | "restored">().notNull(),
    versionId: uuid("version_id").notNull(),
    beforeRestoreVersionId: uuid("before_restore_version_id"),
    generation: uuid("generation").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({
      columns: [table.documentId, table.operationId],
      name: "document_version_restore_operations_pk",
    }),
    check(
      "document_version_restore_operations_outcome_valid",
      sql`${table.outcome} in ('restored', 'already-current')`,
    ),
  ],
);
export { documentVersionRestoreOperationModel };
