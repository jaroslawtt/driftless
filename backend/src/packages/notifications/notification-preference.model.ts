import { type NotificationTypeValue } from "@shared/index";
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
// Model file, not the barrel: drizzle-kit loads models in Node (ADR-0005).
import { userModel } from "../users/user.model";

// A user's choice per type (ADR-0021, decision 9). No row means the type is
// on. There is no "by email" column: the epic that builds email adds it.
const notificationPreferenceModel = pgTable(
  "notification_preferences",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => userModel.id, { onDelete: "cascade" }),
    type: text("type").$type<NotificationTypeValue>().notNull(),
    inApp: boolean("in_app").notNull().default(true),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.type] }),
    check(
      "notification_preferences_type_valid",
      sql`${table.type} in ('mention', 'comment-reply', 'document-access', 'space-access', 'document-restored')`,
    ),
  ],
);

export { notificationPreferenceModel };
