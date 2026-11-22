import { type DocumentContent } from "@shared/index";
import {
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
// The model file, not the barrels: drizzle-kit loads models in Node and the
// barrels pull in the database client, which reads Bun.env (ADR-0005).
import { documentModel } from "../documents/document.model";

// A document's one web publication (ADR-0029, decision 1): a snapshot taken
// when the owner published or last refreshed it, behind a token of its own.
// The token is stored as is, so the owner can copy the link again. The
// cascade from the document removes the publication on purge, on the Trash
// purger's delete and with an account.
const documentPublicationModel = pgTable(
  "document_publications",
  {
    documentId: uuid("document_id")
      .primaryKey()
      .references(() => documentModel.id, { onDelete: "cascade" }),
    token: text("token").notNull(),
    title: text("title").notNull(),
    content: jsonb("content").$type<DocumentContent>().notNull(),
    // SHA-256 of the snapshot's canonical JSON (the history's helper): `isCurrent`
    // compares it with the hash of the document's current content.
    contentHash: text("content_hash").notNull(),
    publishedAt: timestamp("published_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("document_publications_token_unique").on(table.token),
  ],
);

export { documentPublicationModel };
