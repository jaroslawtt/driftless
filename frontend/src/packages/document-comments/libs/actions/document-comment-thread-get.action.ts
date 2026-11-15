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

// One thread with all its comments: GET /documents/:id/comments/:threadId.
const documentCommentThreadGetAction = async (
  documentId: string,
  threadId: string,
): Promise<DocumentCommentsActionResult<DocumentCommentThreadDetailDto>> => {
  return await requestDocumentComments({
    documentId,
    threadId,
    getPath: (id, ids) => {
      return getDocumentCommentsApiPath(
        DocumentCommentsApiPath.$THREAD_ID,
        id,
        ids,
      );
    },
    options: { method: "GET" },
    response: documentCommentThreadDetailValidationSchema,
  });
};

export { documentCommentThreadGetAction };
