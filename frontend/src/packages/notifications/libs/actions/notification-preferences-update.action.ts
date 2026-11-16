"use server";
import {
  NotificationsApiPath,
  notificationPreferencesUpdateValidationSchema,
  notificationPreferencesValidationSchema,
  type NotificationPreferencesResponseDto,
  type NotificationTypeValue,
} from "@shared/index";
import {
  getNotificationsApiPath,
  requestNotifications,
} from "../helpers/helpers";
import { type NotificationsActionResult } from "../types/types";
import { GENERIC_ERROR_MESSAGE } from "~/libs/packages/api/api";

// PUT /notifications/preferences (ADR-0021, decision 9) with one type: the
// answer holds all five, which is what the settings show.
const notificationPreferencesUpdateAction = async (
  type: NotificationTypeValue,
  inApp: boolean,
): Promise<NotificationsActionResult<NotificationPreferencesResponseDto>> => {
  const body = notificationPreferencesUpdateValidationSchema.safeParse({
    preferences: [{ type, inApp }],
  });

  if (!body.success) {
    return {
      status: "error",
      reason: "invalid",
      message: GENERIC_ERROR_MESSAGE,
    };
  }

  return await requestNotifications({
    path: getNotificationsApiPath(NotificationsApiPath.PREFERENCES),
    options: { method: "PUT", body: body.data },
    response: notificationPreferencesValidationSchema,
  });
};

export { notificationPreferencesUpdateAction };
