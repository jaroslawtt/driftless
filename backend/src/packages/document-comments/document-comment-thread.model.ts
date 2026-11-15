import { type DocumentCommentStatusValue } from "@shared/index";
import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  index,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
// Model files, not the barrels: drizzle-kit loads models in Node (ADR-0005).
import { bytea, documentModel } from "../documents/document.model";
import { userModel } from "../users/user.model";

// A comment thread anchored to a text range by two Yjs relative positions
// (ADR-0019, decisions 1 and 8). Not part of `content`, history or search.
const documentCommentThreadModel = pgTable(
  "document_comment_threads",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    documentId: uuid("document_id")
      .notNull()
      .references(() => documentModel.id, { onDelete: "cascade" }),
    // documents.generation when the thread was made; another one after a
    // restore means "Detached" (the client decides).
    generation: uuid("generation").notNull(),
    anchorStart: bytea("anchor_start").notNull(),
    anchorEnd: bytea("anchor_end").notNull(),
    quote: text("quote").notNull(),
    status: text("status")
      .$type<DocumentCommentStatusValue>()
      .notNull()
      .default("open"),
    authorId: uuid("author_id").references(() => userModel.id, {
      onDelete: "set null",
    }),
    resolvedBy: uuid("resolved_by").references(() => userModel.id, {
      onDelete: "set null",
    }),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    // Grows by one with every change of the thread (ADR-0019, decision 8).
    version: bigint("version", { mode: "number" }).notNull().default(1),
    requestId: uuid("request_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("document_comment_threads_document_status_index").on(
      table.documentId,
      table.status,
      table.createdAt,
      table.id,
    ),
    uniqueIndex("document_comment_threads_request_unique").on(
      table.documentId,
      table.authorId,
      table.requestId,
    ),
    check(
      "document_comment_threads_anchor_start_size",
      sql`octet_length(${table.anchorStart}) <= 256`,
    ),
    check(
      "document_comment_threads_anchor_end_size",
      sql`octet_length(${table.anchorEnd}) <= 256`,
    ),
    check(
      "document_comment_threads_quote_length",
      sql`char_length(${table.quote}) <= 200`,
    ),
    check(
      "document_comment_threads_status_valid",
      sql`${table.status} in ('open', 'resolved')`,
    ),
  ],
);

export { documentCommentThreadModel };
