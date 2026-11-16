import { z } from "zod";
import { DocumentRole } from "../../../documents/documents";
import { notificationTypeValidationSchema } from "./notification-request.validation-schema";

// Never an email, never the text of a comment: the row holds ids and the
// title or name is read when the list is (ADR-0021, decision 7).
const notificationActorValidationSchema = z
  .strictObject({ id: z.guid(), fullName: z.string() })
  .nullable();

const notificationValidationSchema = z.strictObject({
  id: z.guid(),
  type: notificationTypeValidationSchema,
  actor: notificationActorValidationSchema,
  document: z.strictObject({ id: z.guid(), title: z.string() }).nullable(),
  space: z.strictObject({ id: z.guid(), name: z.string() }).nullable(),
  threadId: z.guid().nullable(),
  commentId: z.guid().nullable(),
  role: z.enum([DocumentRole.VIEWER, DocumentRole.EDITOR]).nullable(),
  count: z.number().int().positive().safe(),
  createdAt: z.iso.datetime(),
  lastAt: z.iso.datetime(),
  readAt: z.iso.datetime().nullable(),
});

const unreadCountValidationSchema = z.number().int().nonnegative().safe();

const notificationListValidationSchema = z.strictObject({
  items: z.array(notificationValidationSchema),
  nextCursor: z.string().nullable(),
  unreadCount: unreadCountValidationSchema,
});

const notificationUnreadCountValidationSchema = z.strictObject({
  unreadCount: unreadCountValidationSchema,
});

const notificationPreferencesValidationSchema = z.strictObject({
  preferences: z.array(
    z.strictObject({
      type: notificationTypeValidationSchema,
      inApp: z.boolean(),
    }),
  ),
});

export {
  notificationListValidationSchema,
  notificationPreferencesValidationSchema,
  notificationUnreadCountValidationSchema,
  notificationValidationSchema,
};
