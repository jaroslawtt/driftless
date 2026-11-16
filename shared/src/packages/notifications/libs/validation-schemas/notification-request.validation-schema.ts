import { z } from "zod";
import { NOTIFICATION_TYPES, NotificationLimit } from "../constants/constants";

// The cursor: the last row's `last_at` (with its microseconds), an
// underscore and its id, as the resolved comment threads' (ADR-0021,
// decision 6).
const CURSOR_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

const notificationListQueryValidationSchema = z.strictObject({
  before: z.string().regex(CURSOR_PATTERN).optional(),
  // Digits only: "1e1", "1.0" and "" are refused rather than coerced.
  pageSize: z
    .string()
    .regex(/^\d+$/u)
    .transform(Number)
    .pipe(z.int().min(1).max(NotificationLimit.PAGE_SIZE_MAX))
    .default(NotificationLimit.PAGE_SIZE),
});

const notificationTypeValidationSchema = z.enum(NOTIFICATION_TYPES);

const notificationPreferenceValidationSchema = z.strictObject({
  type: notificationTypeValidationSchema,
  inApp: z.boolean(),
});

const notificationPreferencesUpdateValidationSchema = z.strictObject({
  preferences: z
    .array(notificationPreferenceValidationSchema)
    .min(1)
    .max(NOTIFICATION_TYPES.length)
    .refine(
      (preferences) =>
        new Set(preferences.map(({ type }) => type)).size ===
        preferences.length,
      "A type may be named once",
    ),
});

export {
  notificationListQueryValidationSchema,
  notificationPreferencesUpdateValidationSchema,
  notificationPreferenceValidationSchema,
  notificationTypeValidationSchema,
};
