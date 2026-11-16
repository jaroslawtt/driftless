"use server";
import {
  NotificationsApiPath,
  notificationPreferencesValidationSchema,
  type NotificationPreferencesResponseDto,
} from "@shared/index";
import {
  getNotificationsApiPath,
  requestNotifications,
} from "../helpers/helpers";
import { type NotificationsActionResult } from "../types/types";

// GET /notifications/preferences (ADR-0021, decision 9): every type with its
// `inApp`, in the order of the list of types.
const notificationPreferencesGetAction = async (): Promise<
  NotificationsActionResult<NotificationPreferencesResponseDto>
> => {
  return await requestNotifications({
    path: getNotificationsApiPath(NotificationsApiPath.PREFERENCES),
    options: { method: "GET" },
    response: notificationPreferencesValidationSchema,
  });
};

export { notificationPreferencesGetAction };
