import { DocumentController } from "./document.controller";
import { DocumentRepository } from "./document.repository";
import { DocumentService } from "./document.service";
import { database } from "~/libs/packages/database/database";
import { sessionPlugin } from "~/packages/auth/auth";

const documentRepository = new DocumentRepository(database.client);
const documentService = new DocumentService({ database, documentRepository });
const documentController = new DocumentController({
  documentService,
  sessionPlugin,
});

export { documentController, documentService };
export { DocumentNotFoundError } from "./libs/exceptions/exceptions";
export {
  type IDocumentLifecycleListener,
  type ILiveDocumentSource,
} from "./libs/interfaces/interfaces";
export { DocumentRepository } from "./document.repository";
export { DocumentEntity } from "./document.entity";
export { backfillDocumentExcerpts } from "./libs/helpers/backfill-document-excerpts/backfill-document-excerpts.helper";
export { type DocumentService } from "./document.service";
export {
  type DocumentNewObject,
  type DocumentObject,
  type LiveDocumentObject,
} from "./libs/types/types";
