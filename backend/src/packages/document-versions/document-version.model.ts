import {
  type DocumentContent,
  type DocumentVersionKindValue,
} from "@shared/index";
import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { documentModel } from "../documents/document.model";
import { userModel } from "../users/user.model";

const documentVersionModel = pgTable(
  "document_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    documentId: uuid("document_id")
      .notNull()
      .references(() => documentModel.id, { onDelete: "cascade" }),
    historySequence: bigint("history_sequence", { mode: "number" }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    schemaVersion: text("schema_version").notNull(),
    contentHash: text("content_hash").notNull(),
    contentBytes: integer("content_bytes").notNull(),
    content: jsonb("content").$type<DocumentContent>().notNull(),
    kind: text("kind").$type<DocumentVersionKindValue>().notNull(),
    name: text("name"),
    checkpointCreatorId: uuid("checkpoint_creator_id").references(
      () => userModel.id,
      { onDelete: "set null" },
    ),
    sourceGeneration: uuid("source_generation").notNull(),
  },
  (table) => [
    uniqueIndex("document_versions_sequence_unique").on(
      table.documentId,
      table.historySequence,
    ),
    index("document_versions_document_kind_index").on(
      table.documentId,
      table.kind,
    ),
    check(
      "document_versions_sequence_positive",
      sql`${table.historySequence} > 0`,
    ),
    check(
      "document_versions_bytes_valid",
      sql`${table.contentBytes} > 0 and ${table.contentBytes} <= 1048576`,
    ),
    check(
      "document_versions_kind_valid",
      sql`${table.kind} in ('baseline', 'automatic', 'named', 'before-restore')`,
    ),
    check(
      "document_versions_name_valid",
      sql`(${table.kind} = 'named' and ${table.name} is not null and char_length(${table.name}) between 1 and 120) or (${table.kind} <> 'named' and ${table.name} is null)`,
    ),
  ],
);
export { documentVersionModel };
