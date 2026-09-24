import { DocumentController } from "./document.controller";
import { DocumentRepository } from "./document.repository";
import { DocumentService } from "./document.service";
import { database } from "~/libs/packages/database/database";
import { sessionPlugin } from "~/packages/auth/auth";

const documentRepository = new DocumentRepository(database.client);
const documentService = new DocumentService({ documentRepository });
const documentController = new DocumentController({
  documentService,
  sessionPlugin,
});

export { documentController };
export {
  DocumentNotFoundError,
  DocumentVersionConflictError,
} from "./libs/exceptions/exceptions";
export { DocumentEntity } from "./document.entity";
export { type DocumentService } from "./document.service";
export {
  type DocumentNewObject,
  type DocumentObject,
} from "./libs/types/types";
