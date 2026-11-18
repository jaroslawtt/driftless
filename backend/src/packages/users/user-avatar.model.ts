import { type AccountAvatarType } from "@shared/index";
import { sql } from "drizzle-orm";
import {
  check,
  integer,
  pgSequence,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
// The model file, not the barrel: drizzle-kit loads models in Node (ADR-0005).
import { userModel } from "./user.model";

// Every avatar version comes from one sequence, so a version is never given
// twice, not even to the same user after a removal and a new upload: the
// picture's address carries it (`?v=`), and a browser keeps a picture it has
// drawn by its address for the life of the page.
const userAvatarVersionSequence = pgSequence("user_avatar_version_seq");

// A user's own avatar (ADR-0024, decision 9): one row per user who has one.
// The bytes are a file under `<ATTACHMENTS_DIR>/avatars`, named by
// `storage_key`; the row holds what the server found out about them. A
// table, not columns of `users`: nothing that reads `users` (sign-in, the
// session, the lists) needs the picture's metadata.
const userAvatarModel = pgTable(
  "user_avatars",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => userModel.id, { onDelete: "cascade" }),
    // A server UUID: the only thing a disk path is built from.
    storageKey: uuid("storage_key").notNull().unique(),
    // Found by the first bytes, never taken from the request.
    contentType: text("content_type").$type<AccountAvatarType>().notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    sha256: text("sha256").notNull(),
    // From userAvatarVersionSequence at every upload.
    version: integer("version").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      "user_avatars_content_type_valid",
      sql`${table.contentType} in ('image/png', 'image/jpeg', 'image/webp')`,
    ),
    check("user_avatars_size_valid", sql`${table.sizeBytes} > 0`),
    check("user_avatars_version_valid", sql`${table.version} > 0`),
  ],
);

export { userAvatarModel, userAvatarVersionSequence };
