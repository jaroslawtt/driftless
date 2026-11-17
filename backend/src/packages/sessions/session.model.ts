import { sql } from "drizzle-orm";
import {
  check,
  index,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
// The model file, not the users barrel: drizzle-kit loads models in Node and
// the barrel pulls in the database client, which reads Bun.env (ADR-0005).
import { userModel } from "../users/user.model";

const sessionModel = pgTable(
  "sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => userModel.id, { onDelete: "cascade" }),
    // SHA-256 of the token, hex. The token itself is never stored.
    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    // What the browser said it was when the session began (ADR-0024,
    // decision 6): forwarded by the Next server, a hint and no proof. NULL
    // for a session from before the column or one with none.
    userAgent: text("user_agent"),
    // Written at sign-in and sign-up, then by the session plugin at most every
    // 5 minutes. NULL for a session from before the column: the list shows
    // created_at then. No default, so the migration leaves old rows NULL.
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  },
  (table) => [
    check(
      "sessions_user_agent_length",
      sql`char_length(${table.userAgent}) <= 512`,
    ),
    uniqueIndex("sessions_token_hash_unique").on(table.tokenHash),
    // For the cascade on user delete and for revoking every session of a user.
    index("sessions_user_id_index").on(table.userId),
  ],
);

export { sessionModel };
