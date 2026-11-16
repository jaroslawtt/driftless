import { describe, expect, test } from "vitest";
import {
  NOTIFICATION_TYPES,
  NotificationLimit,
  NotificationType,
  notificationListQueryValidationSchema,
  notificationListValidationSchema,
  notificationPreferencesUpdateValidationSchema,
  notificationPreferencesValidationSchema,
  notificationValidationSchema,
} from "./notifications";

const id = "7b0a6f4e-2a3c-4f67-9a1d-0b7a5d1c9e11";
const cursor = `2026-11-16T10:00:00.123456Z_${id}`;

describe("notification limits", () => {
  test("hold the figures of ADR-0021, decision 9", () => {
    expect(NotificationLimit).toEqual({
      PER_USER_MAX: 500,
      READ_RETENTION_DAYS: 30,
      UNREAD_RETENTION_DAYS: 90,
      PAGE_SIZE: 20,
      PAGE_SIZE_MAX: 50,
      REQUEST_BODY_MAX_BYTES: 4096,
      READS_PER_MINUTE: 60,
      WRITES_PER_MINUTE: 30,
      MENTIONABLE_MAX: 10,
      MENTIONABLE_PER_MINUTE: 120,
    });
  });

  test("the type list holds every type once, in the table's order", () => {
    expect(NOTIFICATION_TYPES).toEqual(Object.values(NotificationType));
    expect(new Set(NOTIFICATION_TYPES).size).toBe(5);
  });
});

describe("notificationListQueryValidationSchema", () => {
  test("defaults the page and accepts a cursor", () => {
    expect(notificationListQueryValidationSchema.parse({})).toEqual({
      pageSize: 20,
    });
    expect(
      notificationListQueryValidationSchema.parse({
        before: cursor,
        pageSize: "50",
      }),
    ).toEqual({ before: cursor, pageSize: 50 });
  });

  test.each([
    { pageSize: "0" },
    { pageSize: "51" },
    { pageSize: "1e1" },
    { pageSize: "" },
    { before: `2026-11-16T10:00:00Z_${id}` },
    { before: cursor, extra: "1" },
  ])("refuses %j", (query) => {
    expect(notificationListQueryValidationSchema.safeParse(query).success).toBe(
      false,
    );
  });
});

describe("notificationPreferencesUpdateValidationSchema", () => {
  test("takes one to five distinct types", () => {
    expect(
      notificationPreferencesUpdateValidationSchema.safeParse({
        preferences: [{ type: "mention", inApp: false }],
      }).success,
    ).toBe(true);
    expect(
      notificationPreferencesUpdateValidationSchema.safeParse({
        preferences: NOTIFICATION_TYPES.map((type) => ({ type, inApp: true })),
      }).success,
    ).toBe(true);
  });

  test.each([
    { preferences: [] },
    {
      preferences: [
        { type: "mention", inApp: true },
        { type: "mention", inApp: false },
      ],
    },
    { preferences: [{ type: "unknown", inApp: true }] },
    { preferences: [{ type: "mention", inApp: "yes" }] },
    { preferences: [{ type: "mention", inApp: true, email: true }] },
    { preferences: [{ type: "mention", inApp: true }], extra: 1 },
    {},
  ])("refuses %j", (body) => {
    expect(
      notificationPreferencesUpdateValidationSchema.safeParse(body).success,
    ).toBe(false);
  });
});

describe("response schemas", () => {
  const item = {
    id,
    type: "comment-reply",
    actor: { id, fullName: "Ada" },
    document: { id, title: "Plan" },
    space: null,
    threadId: id,
    commentId: null,
    role: null,
    count: 2,
    createdAt: "2026-11-16T10:00:00.000Z",
    lastAt: "2026-11-16T10:00:00.000Z",
    readAt: null,
  };

  test("a list item and a list", () => {
    expect(notificationValidationSchema.parse(item)).toEqual(item);
    expect(
      notificationListValidationSchema.parse({
        items: [item],
        nextCursor: null,
        unreadCount: 1,
      }).unreadCount,
    ).toBe(1);
  });

  test("an item carries no email and no comment text", () => {
    expect(
      notificationValidationSchema.safeParse({
        ...item,
        actor: { id, fullName: "Ada", email: "ada@example.com" },
      }).success,
    ).toBe(false);
    expect(
      notificationValidationSchema.safeParse({ ...item, body: "text" }).success,
    ).toBe(false);
  });

  test("preferences answer", () => {
    expect(
      notificationPreferencesValidationSchema.safeParse({
        preferences: [{ type: "mention", inApp: true }],
      }).success,
    ).toBe(true);
  });
});
