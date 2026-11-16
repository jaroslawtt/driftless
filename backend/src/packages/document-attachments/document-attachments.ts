import { DocumentAttachmentController } from "./document-attachment.controller";
import { DocumentAttachmentRepository } from "./document-attachment.repository";
import { DocumentAttachmentService } from "./document-attachment.service";
import { AttachmentSweepRule } from "./libs/constants/constants";
import { LocalDiskAttachmentStorage } from "./libs/packages/attachment-storage/attachment-storage";
import { AttachmentSweeper } from "./libs/packages/attachment-sweeper/attachment-sweeper";
import { config } from "~/libs/packages/config/config";
import { database } from "~/libs/packages/database/database";
import { sessionPlugin } from "~/packages/auth/auth";

const attachmentStorage = new LocalDiskAttachmentStorage({
  directory: config.attachments.dir,
});
const documentAttachmentRepository = new DocumentAttachmentRepository(
  database.client,
);
const documentAttachmentService = new DocumentAttachmentService({
  repository: documentAttachmentRepository,
  storage: attachmentStorage,
});
const documentAttachmentController = new DocumentAttachmentController({
  documentAttachmentService,
  sessionPlugin,
});

// Started and stopped by src/index.ts, never by a test: removing what nothing
// uses is the process's job, not the module's.
const attachmentSweeper = new AttachmentSweeper({
  batchSize: AttachmentSweepRule.BATCH_SIZE,
  interval: AttachmentSweepRule.INTERVAL,
  orphanAfter: AttachmentSweepRule.ORPHAN_AFTER,
  repository: documentAttachmentRepository,
  storage: attachmentStorage,
  unreferencedAfter: AttachmentSweepRule.UNREFERENCED_AFTER,
});

export {
  attachmentStorage,
  attachmentSweeper,
  documentAttachmentController,
  documentAttachmentService,
};
export {
  AttachmentStorageError,
  DocumentAttachmentError,
} from "./libs/exceptions/exceptions";
export {
  type IAttachmentStorage,
  type IStagedAttachment,
  type IStoredAttachmentInfo,
} from "./libs/interfaces/interfaces";
export { startAttachmentSweeper } from "./libs/packages/attachment-sweeper/attachment-sweeper";
export { AttachmentSweepRule } from "./libs/constants/constants";
