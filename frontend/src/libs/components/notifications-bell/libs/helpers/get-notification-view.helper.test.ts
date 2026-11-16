import { type NotificationDto, NotificationType } from "@shared/index";
import { describe, expect, it } from "vitest";
import { getNotificationView } from "./get-notification-view.helper";

const DOCUMENT_ID = "0b8f2c1e-5d4a-4f3b-9c2d-1e0f9a8b7c6d";
const SPACE_ID = "8b8f2c1e-5d4a-4f3b-9c2d-1e0f9a8b7c6d";
const USER_ID = "1b8f2c1e-5d4a-4f3b-9c2d-1e0f9a8b7c6d";
const AT = "2026-11-16T10:00:00.000Z";

const make = (overrides: Partial<NotificationDto>): NotificationDto => ({
  id: "3f1c2b8e-8f3a-4d2e-9b7a-1c2d3e4f5a6b",
  type: NotificationType.MENTION,
  actor: { id: USER_ID, fullName: "Ada Lovelace" },
  document: { id: DOCUMENT_ID, title: "Plan" },
  space: null,
  threadId: null,
  commentId: null,
  role: null,
  count: 1,
  createdAt: AT,
  lastAt: AT,
  readAt: null,
  ...overrides,
});

describe("getNotificationView", () => {
  it("a mention names who mentioned you and leads to the document", () => {
    expect(getNotificationView(make({}))).toEqual({
      id: "3f1c2b8e-8f3a-4d2e-9b7a-1c2d3e4f5a6b",
      text: "Ada Lovelace mentioned you",
      detail: "Plan",
      href: `/documents/${DOCUMENT_ID}`,
      isUnread: true,
      lastAt: AT,
    });
  });

  it("an actor that is gone is 'Someone'", () => {
    expect(getNotificationView(make({ actor: null }))?.text).toBe(
      "Someone mentioned you",
    );
  });

  it("a reply, and several merged replies", () => {
    const reply = make({ type: NotificationType.COMMENT_REPLY });

    expect(getNotificationView(reply)?.text).toBe(
      "New reply from Ada Lovelace",
    );
    expect(getNotificationView({ ...reply, count: 3 })?.text).toBe(
      "3 new replies from Ada Lovelace",
    );
    expect(getNotificationView({ ...reply, actor: null })?.text).toBe(
      "New reply",
    );
  });

  it("access to a document names the role", () => {
    const access = make({
      type: NotificationType.DOCUMENT_ACCESS,
      role: "editor",
    });

    expect(getNotificationView(access)?.text).toBe(
      "You were given access (Can edit)",
    );
    expect(getNotificationView({ ...access, role: "viewer" })?.text).toBe(
      "You were given access (Can view)",
    );
  });

  it("joining a space leads to the space", () => {
    const joined = make({
      type: NotificationType.SPACE_ACCESS,
      document: null,
      space: { id: SPACE_ID, name: "Team" },
      role: "editor",
    });

    expect(getNotificationView(joined)).toMatchObject({
      text: "You joined Team",
      detail: "Can edit",
      href: `/?space=${SPACE_ID}`,
    });
  });

  it("a restore names the document and who restored it", () => {
    expect(
      getNotificationView(make({ type: NotificationType.DOCUMENT_RESTORED })),
    ).toMatchObject({
      text: "Plan was restored",
      detail: "Restored by Ada Lovelace",
      href: `/documents/${DOCUMENT_ID}`,
    });
  });

  it("a read row is not unread", () => {
    expect(getNotificationView(make({ readAt: AT }))?.isUnread).toBe(false);
  });

  it("a row without a title or a name is not shown", () => {
    expect(getNotificationView(make({ document: null }))).toBeNull();
    expect(
      getNotificationView(make({ document: { id: DOCUMENT_ID, title: "  " } })),
    ).toBeNull();
    expect(
      getNotificationView(
        make({
          type: NotificationType.SPACE_ACCESS,
          document: null,
          space: null,
        }),
      ),
    ).toBeNull();
    expect(
      getNotificationView(
        make({
          type: NotificationType.SPACE_ACCESS,
          document: null,
          space: { id: SPACE_ID, name: "" },
        }),
      ),
    ).toBeNull();
  });
});
