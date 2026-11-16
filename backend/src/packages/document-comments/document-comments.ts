import { DocumentCommentController } from "./document-comment.controller";
import { DocumentCommentRepository } from "./document-comment.repository";
import { DocumentCommentService } from "./document-comment.service";
import { database } from "~/libs/packages/database/database";
import { sessionPlugin } from "~/packages/auth/auth";

const documentCommentService = new DocumentCommentService({
  repository: new DocumentCommentRepository(database.client),
});
const documentCommentController = new DocumentCommentController({
  documentCommentService,
  sessionPlugin,
});

export { documentCommentController, documentCommentService };
export { DocumentCommentError } from "./libs/exceptions/exceptions";
export {
  type DocumentCommentChange,
  type DocumentCommentWrite,
  type IDocumentCommentListener,
  type IDocumentCommentWriteListener,
} from "./libs/interfaces/interfaces";
