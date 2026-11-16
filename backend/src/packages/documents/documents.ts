import { DocumentController } from "./document.controller";
import { DocumentRepository } from "./document.repository";
import { DocumentService } from "./document.service";
import { TrashPurgeRule } from "./libs/constants/constants";
import { DocumentTrashPurger } from "./libs/packages/trash-purger/trash-purger";
import { database } from "~/libs/packages/database/database";
import { sessionPlugin } from "~/packages/auth/auth";
import { attachmentStorage } from "~/packages/document-attachments/document-attachments";
import { spaceAccessService, spaceRepository } from "~/packages/spaces/spaces";

const documentRepository = new DocumentRepository(database.client);
// A purged document's attachment files go after its commit (ADR-0022,
// decision 6); the storage is the attachments package's.
const deleteAttachmentFile = async (key: string): Promise<void> => {
  await attachmentStorage.delete(key);
};
const documentService = new DocumentService({
  database,
  deleteAttachmentFile,
  documentRepository,
  spaceAccessService,
  spaceRepository,
});
const documentController = new DocumentController({
  documentService,
  sessionPlugin,
});

// Started and stopped by src/index.ts, never by a test: deleting what is
// 30 days in Trash is the process's job, not the module's.
const documentTrashPurger = new DocumentTrashPurger({
  batchSize: TrashPurgeRule.BATCH_SIZE,
  deleteAttachmentFile,
  documentRepository,
  interval: TrashPurgeRule.INTERVAL,
});

export { documentController, documentService, documentTrashPurger };
export { startTrashPurger } from "./libs/packages/trash-purger/trash-purger";
export { DocumentNotFoundError } from "./libs/exceptions/exceptions";
export {
  type IDocumentLifecycleListener,
  type ILiveDocumentSource,
} from "./libs/interfaces/interfaces";
export { DocumentRepository } from "./document.repository";
export { DocumentEntity } from "./document.entity";
export {
  type DocumentSearchFields,
  getDocumentSearchFields,
  getSearchTextHash,
  getSearchVector,
} from "./libs/helpers/get-document-search-fields/get-document-search-fields.helper";
export { backfillDocumentExcerpts } from "./libs/helpers/backfill-document-excerpts/backfill-document-excerpts.helper";
export { backfillDocumentSearchText } from "./libs/helpers/backfill-document-search-text/backfill-document-search-text.helper";
export { type DocumentService } from "./document.service";
export {
  type DocumentNewObject,
  type DocumentObject,
  type LiveDocumentObject,
} from "./libs/types/types";
