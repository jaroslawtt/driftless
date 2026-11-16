import { NotificationRetentionRule } from "./libs/constants/constants";
import { NotificationProducer } from "./libs/packages/notification-producer/notification-producer";
import { NotificationPurger } from "./libs/packages/notification-purger/notification-purger";
import { NotificationController } from "./notification.controller";
import { NotificationRepository } from "./notification.repository";
import { NotificationService } from "./notification.service";
import { database } from "~/libs/packages/database/database";
import { sessionPlugin } from "~/packages/auth/auth";
import { documentCommentService } from "~/packages/document-comments/document-comments";
import { documentSharingService } from "~/packages/document-sharing/document-sharing";
import { documentVersionService } from "~/packages/document-versions/document-versions";
import { spaceService } from "~/packages/spaces/spaces";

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
// The producers (ADR-0021, decisions 2-4): the domain services call them
// after a commit and never wait. The domain packages do not import this
// package; the setters below are the only link.
const notificationProducer = new NotificationProducer({
  notificationService,
  repository: notificationRepository,
});

documentSharingService.setAccessGrantListener(notificationProducer);
spaceService.setAccessGrantListener(notificationProducer);
documentCommentService.setWriteListener(notificationProducer);
documentVersionService.setRestoreListener(notificationProducer);

// Started and stopped in src/index.ts.
const notificationPurger = new NotificationPurger({
  batchSize: NotificationRetentionRule.BATCH_SIZE,
  interval: NotificationRetentionRule.INTERVAL,
  repository: notificationRepository,
});

export {
  notificationController,
  notificationProducer,
  notificationPurger,
  notificationService,
};
export { type NotificationDraft } from "./libs/types/types";
export { startNotificationPurger } from "./libs/packages/notification-purger/notification-purger";
