import { type DocumentContent } from "@shared/index";
import { sql } from "drizzle-orm";
import {
  check,
  bigint,
  foreignKey,
  customType,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
// The model file, not the users barrel: drizzle-kit loads models in Node and
// the barrel pulls in the database client, which reads Bun.env (ADR-0005).
import { spaceFolderModel } from "../spaces/space-folder.model";
import { spaceModel } from "../spaces/space.model";
import { userModel } from "../users/user.model";

// drizzle-orm 0.45 has no bytea column. The postgres driver reads bytea as
// a Buffer (a Uint8Array) and writes one as bytea.
const bytea = customType<{ data: Uint8Array; driverData: Buffer }>({
  dataType: () => "bytea",
  toDriver: (value) =>
    Buffer.from(value.buffer, value.byteOffset, value.length),
  fromDriver: (value) => new Uint8Array(value),
});

// drizzle-orm 0.45 has no tsvector column. The vector is only ever written
// through SQL (to_tsvector) and never read back.
const tsvector = customType<{ data: string }>({
  dataType: () => "tsvector",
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
    // The whole text of the content for full-text search
    // (getDocumentSearchText), its hash and the vector of title and text
    // (ADR-0018, decision 3). Plain columns, not generated: the vector holds
    // the title, which the room writes every time. `search_text_hash` is the
    // SHA-256 hex of the title, U+0000 and the text, '' before the first
    // write or `db:backfill-search-text`. Never read for a list or a
    // document answer.
    searchText: text("search_text").notNull().default(""),
    searchTextHash: text("search_text_hash").notNull().default(""),
    searchVector: tsvector("search_vector"),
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
    // The draft's id (`?draft=` of /documents/new) the document was created
    // from, unique per owner: a repeat of the create with the same id gets
    // this document instead of a second one (ticket collaboration-debt/02).
    // NULL for a document created without one, and for every document
    // older than the column.
    draftId: uuid("draft_id"),
    // Raised by one on every write of the room: a count of writes, no
    // longer a guard against overwriting (ADR-0010, decisions 5 and 11).
    version: integer("version").notNull().default(1),
    generation: uuid("generation").notNull().defaultRandom(),
    lastHistorySequence: bigint("last_history_sequence", { mode: "number" })
      .notNull()
      .default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    // Set by the room's write in the same UPDATE; no DB trigger.
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    // When the owner archived the document and moved it to Trash, NULL
    // otherwise (ADR-0011, decision 1): a document is active while both are
    // NULL. Independent of each other, so a document restored from Trash
    // goes back where it was. Neither touches updated_at or version.
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    trashedAt: timestamp("trashed_at", { withTimezone: true }),
    // The document's one place (ADR-0020, decision 3): outside every space
    // (both NULL), a space's root (`space_id`) or a folder of that space
    // (both). NO ACTION, not CASCADE or RESTRICT: the check at the end of the
    // statement lets a user's delete remove documents and spaces together,
    // while deleting a space that still holds a document fails (the service
    // refuses it first, 409 space-not-empty). Moving changes neither
    // `updated_at` nor `version`.
    spaceId: uuid("space_id").references(() => spaceModel.id),
    folderId: uuid("folder_id"),
  },
  (table) => [
    // For the cascade on user delete and for a user's documents, newest first.
    index("documents_owner_id_updated_at_index").on(
      table.ownerId,
      // NULLS FIRST, as ORDER BY … DESC has it, so the index serves that order.
      table.updatedAt.desc().nullsFirst(),
    ),
    // One document per owner and draft; only rows that have a draft id, so
    // the rows without one stay out of the index. POST /documents inserts
    // with ON CONFLICT on exactly this target and predicate.
    uniqueIndex("documents_owner_id_draft_id_unique")
      .on(table.ownerId, table.draftId)
      .where(sql`${table.draftId} is not null`),
    // Substring search in any case (ILIKE '%…%') for the `title` and `q`
    // filters of GET /documents (ADR-0012, decision 2); needs the pg_trgm
    // extension (migration 0009). A pattern under three characters has no
    // trigram and reads the owner's rows instead.
    index("documents_title_trgm_index").using(
      "gin",
      table.title.op("gin_trgm_ops"),
    ),
    index("documents_excerpt_trgm_index").using(
      "gin",
      table.excerpt.op("gin_trgm_ops"),
    ),
    // Full-text search over the title and the whole text (ADR-0018).
    index("documents_search_vector_index").using("gin", table.searchVector),
    // For the purge of documents past their 30 days in Trash (ADR-0011,
    // decisions 4 and 7); only rows in Trash.
    index("documents_trashed_at_index")
      .on(table.trashedAt)
      .where(sql`${table.trashedAt} is not null`),
    check("documents_version_positive", sql`${table.version} >= 1`),
    // For the place filter of GET /documents and, later, the recompute of a
    // space's members' access.
    index("documents_space_id_index").on(table.spaceId),
    // The folder must lie in the document's space. MATCH SIMPLE skips a row
    // where one column is NULL, so the check below closes the gap of a folder
    // without a space.
    foreignKey({
      name: "documents_folder_space_fk",
      columns: [table.folderId, table.spaceId],
      foreignColumns: [spaceFolderModel.id, spaceFolderModel.spaceId],
    }),
    check(
      "documents_folder_requires_space",
      sql`${table.folderId} is null or ${table.spaceId} is not null`,
    ),
  ],
);

export { bytea, documentModel };
