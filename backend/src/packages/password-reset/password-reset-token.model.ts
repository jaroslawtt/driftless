import {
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

// Password reset tokens (ADR-0024, decision 4): one live row per user at
// most, used once, an hour long. Only the SHA-256 of the token is stored.
const passwordResetTokenModel = pgTable(
  "password_reset_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => userModel.id, { onDelete: "cascade" }),
    // SHA-256 of the token, hex.
    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("password_reset_tokens_token_hash_unique").on(table.tokenHash),
    // For the cascade on user delete and for deleting a user's tokens.
    index("password_reset_tokens_user_id_index").on(table.userId),
  ],
);

export { passwordResetTokenModel };
