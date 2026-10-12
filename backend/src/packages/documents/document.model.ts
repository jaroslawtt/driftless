import { type DocumentContent } from "@shared/index";
import { sql } from "drizzle-orm";
import {
  check,
  customType,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
// The model file, not the users barrel: drizzle-kit loads models in Node and
// the barrel pulls in the database client, which reads Bun.env (ADR-0005).
import { userModel } from "../users/user.model";

// drizzle-orm 0.45 has no bytea column. The postgres driver reads bytea as
// a Buffer (a Uint8Array) and writes one as bytea.
const bytea = customType<{ data: Uint8Array; driverData: Buffer }>({
  dataType: () => "bytea",
  toDriver: (value) =>
    Buffer.from(value.buffer, value.byteOffset, value.length),
  fromDriver: (value) => new Uint8Array(value),
});

const documentModel = pgTable(
  "documents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => userModel.id, { onDelete: "cascade" }),
    // The first heading's text, kept apart so lists need not read the JSON
    // (ADR-0007, decision 2).
    title: text("title").notNull(),
    // The content's plain text after the title, cut for a list
    // (getDocumentExcerpt), written with the content so a list reads neither
    // the JSON nor computes it. Rows older than the column hold '' until
    // `db:backfill-excerpts` fills them.
    excerpt: text("excerpt").notNull().default(""),
    // Tiptap JSON after sanitizeDocumentContent; DocumentRepository is the
    // only writer.
    content: jsonb("content").$type<DocumentContent>().notNull(),
    // The document's Y.Doc, Y.encodeStateAsUpdate of all of it, as POST
    // /documents and then the collaboration room write it, with content,
    // title and excerpt derived from it (ADR-0010, decisions 5 and 6). NULL
    // for a document saved before Yjs, until a room built from `content`
    // first writes it. Never read for a list or a document answer: only the
    // room reads it.
    collaborationState: bytea("collaboration_state"),
    // Raised by one on every write of the room: a count of writes, no
    // longer a guard against overwriting (ADR-0010, decisions 5 and 11).
    version: integer("version").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    // Set by the room's write in the same UPDATE; no DB trigger.
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    // For the cascade on user delete and for a user's documents, newest first.
    index("documents_owner_id_updated_at_index").on(
      table.ownerId,
      // NULLS FIRST, as ORDER BY … DESC has it, so the index serves that order.
      table.updatedAt.desc().nullsFirst(),
    ),
    check("documents_version_positive", sql`${table.version} >= 1`),
  ],
);

export { documentModel };
