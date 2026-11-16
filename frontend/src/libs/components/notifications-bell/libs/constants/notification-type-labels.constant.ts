import { NotificationType, type NotificationTypeValue } from "@shared/index";

// The settings' rows (ADR-0021, decision 9): what each type is called and
// when it is sent. In the order of NOTIFICATION_TYPES.
const NOTIFICATION_TYPE_LABELS = {
  [NotificationType.MENTION]: {
    label: "Mentions",
    description: "Someone mentions you in a comment.",
  },
  [NotificationType.COMMENT_REPLY]: {
    label: "Replies",
    description: "Someone replies in a thread you took part in.",
  },
  [NotificationType.DOCUMENT_ACCESS]: {
    label: "Document access",
    description: "You are given access to a document.",
  },
  [NotificationType.SPACE_ACCESS]: {
    label: "Space access",
    description: "You join a space or your role in it is raised.",
  },
  [NotificationType.DOCUMENT_RESTORED]: {
    label: "Restored documents",
    description: "An earlier version of a document you edit is restored.",
  },
} as const satisfies Record<
  NotificationTypeValue,
  { label: string; description: string }
>;

// How a role in the text of "You were given access (Can edit)" reads.
const NOTIFICATION_ROLE_LABELS = {
  editor: "Can edit",
  viewer: "Can view",
} as const;

export { NOTIFICATION_ROLE_LABELS, NOTIFICATION_TYPE_LABELS };
