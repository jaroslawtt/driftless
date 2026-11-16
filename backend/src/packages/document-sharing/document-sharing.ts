import { DocumentSharingController } from "./document-sharing.controller";
import { DocumentSharingRepository } from "./document-sharing.repository";
import { DocumentSharingService } from "./document-sharing.service";
import { ShareLinkController } from "./share-link.controller";
import { database } from "~/libs/packages/database/database";
import { token } from "~/libs/packages/token/token";
import { sessionPlugin } from "~/packages/auth/auth";
import { DocumentRepository } from "~/packages/documents/document.repository";

const documentSharingService = new DocumentSharingService({
  documentRepository: new DocumentRepository(database.client),
  documentSharingRepository: new DocumentSharingRepository(database.client),
  token,
});
// Mounted under ApiPath.DOCUMENTS, next to the documents controller.
const documentSharingController = new DocumentSharingController({
  documentSharingService,
  sessionPlugin,
});
const shareLinkController = new ShareLinkController({
  documentSharingService,
  sessionPlugin,
});

export {
  documentSharingController,
  documentSharingService,
  shareLinkController,
};
export {
  DocumentMemberNotFoundError,
  ShareLinkNotFoundError,
} from "./libs/exceptions/exceptions";
export {
  type DocumentAccessChange,
  type DocumentAccessGrant,
  type IDocumentAccessGrantListener,
  type IDocumentAccessListener,
} from "./libs/interfaces/interfaces";
