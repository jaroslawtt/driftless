import { sql } from "drizzle-orm";
import {
  check,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { userModel } from "../users/user.model";

// drizzle-kit loads this file in Node: it imports drizzle-orm and the users
// model file directly, never a barrel (see user.model.ts).
const IDENTITY_SUBJECT_UNIQUE = "user_identities_provider_subject_unique";
const IDENTITY_USER_UNIQUE = "user_identities_user_provider_unique";

// The external identities of a user (ADR-0026, decision 2). Looked up by
// `(provider, subject)` only, never by email: an address is not an identity.
// `email` is Google's normalized address when the identity was linked, shown
// and masked in mails, never updated.
const userIdentityModel = pgTable(
  "user_identities",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => userModel.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    subject: text("subject").notNull(),
    email: text("email").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique(IDENTITY_SUBJECT_UNIQUE).on(table.provider, table.subject),
    unique(IDENTITY_USER_UNIQUE).on(table.userId, table.provider),
    check(
      "user_identities_provider_valid",
      sql`${table.provider} in ('google')`,
    ),
    check(
      "user_identities_subject_length",
      sql`char_length(${table.subject}) between 1 and 255`,
    ),
    check(
      "user_identities_email_length",
      sql`char_length(${table.email}) <= 320`,
    ),
  ],
);

export { IDENTITY_SUBJECT_UNIQUE, IDENTITY_USER_UNIQUE, userIdentityModel };
