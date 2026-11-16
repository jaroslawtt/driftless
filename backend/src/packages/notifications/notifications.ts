import { NotificationRetentionRule } from "./libs/constants/constants";
import { NotificationPurger } from "./libs/packages/notification-purger/notification-purger";
import { NotificationController } from "./notification.controller";
import { NotificationRepository } from "./notification.repository";
import { NotificationService } from "./notification.service";
import { database } from "~/libs/packages/database/database";
import { sessionPlugin } from "~/packages/auth/auth";

const notificationRepository = new NotificationRepository(database.client);
// The write path of the producers (`record`, `recordMany`; ticket 03).
const notificationService = new NotificationService({
  database,
  repository: notificationRepository,
});
const notificationController = new NotificationController({
  notificationService,
  sessionPlugin,
});
// Started and stopped in src/index.ts.
const notificationPurger = new NotificationPurger({
  batchSize: NotificationRetentionRule.BATCH_SIZE,
  interval: NotificationRetentionRule.INTERVAL,
  repository: notificationRepository,
});

export { notificationController, notificationPurger, notificationService };
export { type NotificationDraft } from "./libs/types/types";
export { startNotificationPurger } from "./libs/packages/notification-purger/notification-purger";
