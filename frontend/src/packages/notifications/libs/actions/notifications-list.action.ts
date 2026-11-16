"use server";
import {
  NotificationsApiPath,
  notificationListQueryValidationSchema,
  notificationListValidationSchema,
  type NotificationListResponseDto,
} from "@shared/index";
import {
  getNotificationsApiPath,
  requestNotifications,
} from "../helpers/helpers";
import { type NotificationsActionResult } from "../types/types";
import { GENERIC_ERROR_MESSAGE } from "~/libs/packages/api/api";

// GET /notifications?before= (ADR-0021, decision 8): a page of the caller's
// notifications, newest first, with the unread count read in the same
// transaction. `before` is the previous page's `nextCursor`; the page size is
// the server's default. The query is checked as the backend checks it.
const notificationsListAction = async (
  before?: string,
): Promise<NotificationsActionResult<NotificationListResponseDto>> => {
  const query = notificationListQueryValidationSchema.safeParse(
    before === undefined ? {} : { before },
  );

  if (!query.success) {
    return {
      status: "error",
      reason: "invalid",
      message: GENERIC_ERROR_MESSAGE,
    };
  }

  const path = getNotificationsApiPath(NotificationsApiPath.ROOT);

  return await requestNotifications({
    path:
      query.data.before === undefined
        ? path
        : `${path}?${new URLSearchParams({ before: query.data.before }).toString()}`,
    options: { method: "GET" },
    response: notificationListValidationSchema,
  });
};

export { notificationsListAction };
