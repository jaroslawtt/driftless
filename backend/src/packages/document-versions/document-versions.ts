import { DocumentVersionController } from "./document-version.controller";
import { DocumentVersionRepository } from "./document-version.repository";
import { DocumentVersionService } from "./document-version.service";
import { config } from "~/libs/packages/config/config";
import { database } from "~/libs/packages/database/database";
import { sessionPlugin } from "~/packages/auth/auth";
const documentVersionService = new DocumentVersionService(
  new DocumentVersionRepository(database.client),
  { restoreEnabled: config.history.restoreEnabled },
);
const documentVersionController = new DocumentVersionController({
  documentVersionService,
  sessionPlugin,
});
export { documentVersionController, documentVersionService };
export { ensureDocumentBaseline } from "./libs/helpers/helpers";
export {
  type DocumentRestore,
  type IDocumentRestoreListener,
  type IRestoreCoordinator,
  type RestoreExclusiveAccess,
  type RestoreRoomState,
  RestoreStateChangedError,
} from "./libs/interfaces/interfaces";
export { DocumentVersionError } from "./libs/exceptions/exceptions";
