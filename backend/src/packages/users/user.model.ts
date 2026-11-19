import { sql } from "drizzle-orm";
import {
  check,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

// drizzle-kit loads this file in Node (ADR-0005): import only drizzle-orm here,
// never the users barrel, the database barrel or the config package, which
// read Bun.env. Another model that references users imports this file
// directly, not through users.ts, for the same reason.
const EMAIL_UNIQUE_INDEX = "users_email_unique";

const userModel = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // Stored trimmed and lowercased; UserRepository is the only writer.
    email: text("email").notNull(),
    fullName: text("full_name").notNull(),
    // null for an account that signs in with Google only (ADR-0026, decision 2).
    passwordHash: text("password_hash"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    // Bumped only by Drizzle update() through $onUpdate; there is no DB trigger.
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex(EMAIL_UNIQUE_INDEX).on(table.email),
    // Defence in depth behind UserRepository.normalizeEmail: a lowercase-only
    // column keeps the unique index case-insensitive in effect.
    check("users_email_lowercase", sql`${table.email} = lower(${table.email})`),
  ],
);

export { EMAIL_UNIQUE_INDEX, userModel };
