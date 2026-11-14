import { DocumentVersionController } from "./document-version.controller";
import { DocumentVersionRepository } from "./document-version.repository";
import { DocumentVersionService } from "./document-version.service";
import { database } from "~/libs/packages/database/database";
import { sessionPlugin } from "~/packages/auth/auth";
const documentVersionService = new DocumentVersionService(
  new DocumentVersionRepository(database.client),
);
const documentVersionController = new DocumentVersionController({
  documentVersionService,
  sessionPlugin,
});
export { documentVersionController, documentVersionService };
export { ensureDocumentBaseline } from "./libs/helpers/helpers";
export { DocumentVersionError } from "./libs/exceptions/exceptions";
