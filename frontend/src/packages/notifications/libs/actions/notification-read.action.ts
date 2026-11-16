"use server";
import { NotificationsApiPath } from "@shared/index";
import { z } from "zod";
import {
  getNotificationsApiPath,
  requestNotifications,
} from "../helpers/helpers";
import { type NotificationsActionResult } from "../types/types";
import { GENERIC_ERROR_MESSAGE } from "~/libs/packages/api/api";

// The backend's ids are UUIDs; anything else cannot name a notification.
const idSchema = z.guid();

// POST /notifications/:id/read (ADR-0021): 204, and a repeat on a read row is
// 204 with no write. A foreign, missing or hidden id is 404.
const notificationReadAction = async (
  id: string,
): Promise<NotificationsActionResult<null>> => {
  const notificationId = idSchema.safeParse(id);

  if (!notificationId.success) {
    return {
      status: "error",
      reason: "invalid",
      message: GENERIC_ERROR_MESSAGE,
    };
  }

  return await requestNotifications({
    path: getNotificationsApiPath(
      NotificationsApiPath.$ID_READ,
      notificationId.data,
    ),
    options: { method: "POST" },
    response: z.null(),
  });
};

export { notificationReadAction };
