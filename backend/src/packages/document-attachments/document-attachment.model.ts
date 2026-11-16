import { type AttachmentKindValue } from "@shared/index";
import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
// Model files, not the barrels: drizzle-kit loads models in Node (ADR-0005).
import { documentModel } from "../documents/document.model";
import { userModel } from "../users/user.model";

// A file attached to one document (ADR-0022, decision 4). The bytes are on
// disk behind `IAttachmentStorage`; the row holds what the server found out
// about them. Nothing here is part of `content`, history or search.
const documentAttachmentModel = pgTable(
  "document_attachments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    documentId: uuid("document_id")
      .notNull()
      .references(() => documentModel.id, { onDelete: "cascade" }),
    uploaderId: uuid("uploader_id").references(() => userModel.id, {
      onDelete: "set null",
    }),
    // The cleaned name the client sent, never used as a path.
    name: text("name").notNull(),
    // Found by the first bytes, never taken from the request.
    contentType: text("content_type").notNull(),
    kind: text("kind").$type<AttachmentKindValue>().notNull(),
    sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
    sha256: text("sha256").notNull(),
    // Read from the file's header; null for a file that is not a picture.
    width: integer("width"),
    height: integer("height"),
    // A server UUID: the only thing a disk path is built from.
    storageKey: uuid("storage_key").notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("document_attachments_document_created_index").on(
      table.documentId,
      table.createdAt,
    ),
    check(
      "document_attachments_kind_valid",
      sql`${table.kind} in ('image', 'file')`,
    ),
    check("document_attachments_size_valid", sql`${table.sizeBytes} >= 0`),
  ],
);

export { documentAttachmentModel };
