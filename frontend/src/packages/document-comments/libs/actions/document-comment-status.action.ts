"use server";
import {
  DocumentCommentsApiPath,
  documentCommentThreadDetailValidationSchema,
  type DocumentCommentThreadDetailDto,
} from "@shared/index";
import {
  getDocumentCommentsApiPath,
  requestDocumentComments,
} from "../helpers/helpers";
import { type DocumentCommentsActionResult } from "../types/types";

const resolveThread = async (
  documentId: string,
  threadId: string,
  path:
    | typeof DocumentCommentsApiPath.$THREAD_ID_REOPEN
    | typeof DocumentCommentsApiPath.$THREAD_ID_RESOLVE,
): Promise<DocumentCommentsActionResult<DocumentCommentThreadDetailDto>> => {
  return await requestDocumentComments({
    documentId,
    threadId,
    getPath: (id, ids) => {
      return getDocumentCommentsApiPath(path, id, ids);
    },
    options: { method: "POST" },
    response: documentCommentThreadDetailValidationSchema,
  });
};

// POST /documents/:id/comments/:threadId/resolve (ADR-0019): the owner, an
// editor or the thread's author. A repeat is 200 with no write.
const documentCommentResolveAction = async (
  documentId: string,
  threadId: string,
): Promise<DocumentCommentsActionResult<DocumentCommentThreadDetailDto>> => {
  return await resolveThread(
    documentId,
    threadId,
    DocumentCommentsApiPath.$THREAD_ID_RESOLVE,
  );
};

// POST /documents/:id/comments/:threadId/reopen.
const documentCommentReopenAction = async (
  documentId: string,
  threadId: string,
): Promise<DocumentCommentsActionResult<DocumentCommentThreadDetailDto>> => {
  return await resolveThread(
    documentId,
    threadId,
    DocumentCommentsApiPath.$THREAD_ID_REOPEN,
  );
};

export { documentCommentReopenAction, documentCommentResolveAction };
