"use server";
import { NotificationsApiPath } from "@shared/index";
import { z } from "zod";
import {
  getNotificationsApiPath,
  requestNotifications,
} from "../helpers/helpers";
import { type NotificationsActionResult } from "../types/types";

// POST /notifications/read-all (ADR-0021): 204; every unread row of the
// caller, the hidden ones too.
const notificationsReadAllAction = async (): Promise<
  NotificationsActionResult<null>
> => {
  return await requestNotifications({
    path: getNotificationsApiPath(NotificationsApiPath.READ_ALL),
    options: { method: "POST" },
    response: z.null(),
  });
};

export { notificationsReadAllAction };
