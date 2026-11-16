import { DocumentAttachmentController } from "./document-attachment.controller";
import { DocumentAttachmentRepository } from "./document-attachment.repository";
import { DocumentAttachmentService } from "./document-attachment.service";
import { LocalDiskAttachmentStorage } from "./libs/packages/attachment-storage/attachment-storage";
import { config } from "~/libs/packages/config/config";
import { database } from "~/libs/packages/database/database";
import { sessionPlugin } from "~/packages/auth/auth";

const attachmentStorage = new LocalDiskAttachmentStorage({
  directory: config.attachments.dir,
});
const documentAttachmentService = new DocumentAttachmentService({
  repository: new DocumentAttachmentRepository(database.client),
  storage: attachmentStorage,
});
const documentAttachmentController = new DocumentAttachmentController({
  documentAttachmentService,
  sessionPlugin,
});

export {
  attachmentStorage,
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
