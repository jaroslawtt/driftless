// The kinds of notification (ADR-0021, decision 4). The order is the one the
// preferences answer lists them in. A new type is a migration that changes
// the `check` of `notifications` and `notification_preferences`.
const NotificationType = {
  MENTION: "mention",
  COMMENT_REPLY: "comment-reply",
  DOCUMENT_ACCESS: "document-access",
  SPACE_ACCESS: "space-access",
  DOCUMENT_RESTORED: "document-restored",
} as const;

const NOTIFICATION_TYPES = [
  NotificationType.MENTION,
  NotificationType.COMMENT_REPLY,
  NotificationType.DOCUMENT_ACCESS,
  NotificationType.SPACE_ACCESS,
  NotificationType.DOCUMENT_RESTORED,
] as const;

export { NOTIFICATION_TYPES, NotificationType };
