import { type NotificationDto, NotificationType } from "@shared/index";
import { NOTIFICATION_ROLE_LABELS } from "../constants/constants";
import { type NotificationView } from "../types/types";
import { getDocumentPath, getSpacePath } from "~/libs/helpers/helpers";

const getName = (value: null | string): null | string => {
  const name = value?.trim();

  return name === undefined || name === "" ? null : name;
};

// A notification as the list draws it (ADR-0021, decision 7: the row holds
// ids, and the title or the name comes with the list). The sentences are the
// ticket's: "Ada mentioned you", "New reply from Ada", "You were given access
// (Can edit)", "You joined <space>", "<doc> was restored". The comment's
// text is not in the answer and is never shown. `null` for a row whose
// document or space has no name in the answer: it is not drawn, since it
// would lead nowhere and say nothing.
const getNotificationView = (
  notification: NotificationDto,
): NotificationView | null => {
  const documentTitle = getName(notification.document?.title ?? null);
  const spaceName = getName(notification.space?.name ?? null);
  const actor = getName(notification.actor?.fullName ?? null);
  const base = {
    id: notification.id,
    isUnread: notification.readAt === null,
    lastAt: notification.lastAt,
  };

  switch (notification.type) {
    case NotificationType.MENTION: {
      if (notification.document === null || documentTitle === null) {
        return null;
      }

      return {
        ...base,
        text: `${actor ?? "Someone"} mentioned you`,
        detail: documentTitle,
        href: getDocumentPath(notification.document.id),
      };
    }
    case NotificationType.COMMENT_REPLY: {
      if (notification.document === null || documentTitle === null) {
        return null;
      }

      const from = actor === null ? "" : ` from ${actor}`;

      return {
        ...base,
        text:
          notification.count > 1
            ? `${notification.count} new replies${from}`
            : `New reply${from}`,
        detail: documentTitle,
        href: getDocumentPath(notification.document.id),
      };
    }
    case NotificationType.DOCUMENT_ACCESS: {
      if (notification.document === null || documentTitle === null) {
        return null;
      }

      return {
        ...base,
        text:
          notification.role === null
            ? "You were given access"
            : `You were given access (${NOTIFICATION_ROLE_LABELS[notification.role]})`,
        detail: documentTitle,
        href: getDocumentPath(notification.document.id),
      };
    }
    case NotificationType.SPACE_ACCESS: {
      if (notification.space === null || spaceName === null) {
        return null;
      }

      return {
        ...base,
        text: `You joined ${spaceName}`,
        detail:
          notification.role === null
            ? null
            : NOTIFICATION_ROLE_LABELS[notification.role],
        href: getSpacePath(notification.space.id),
      };
    }
    case NotificationType.DOCUMENT_RESTORED: {
      if (notification.document === null || documentTitle === null) {
        return null;
      }

      return {
        ...base,
        text: `${documentTitle} was restored`,
        detail: actor === null ? null : `Restored by ${actor}`,
        href: getDocumentPath(notification.document.id),
      };
    }
    default: {
      const exhaustive: never = notification.type;

      return exhaustive;
    }
  }
};

export { getNotificationView };
