"use server";
import { DocumentCommentsApiPath } from "@shared/index";
import { z } from "zod";
import {
  getDocumentCommentsApiPath,
  requestDocumentComments,
} from "../helpers/helpers";
import { type DocumentCommentsActionResult } from "../types/types";

// DELETE /documents/:id/comments/:threadId/comments/:commentId, 204
// (ADR-0019). Deleting the first comment deletes the thread.
const documentCommentDeleteAction = async (
  documentId: string,
  threadId: string,
  commentId: string,
): Promise<DocumentCommentsActionResult<null>> => {
  return await requestDocumentComments({
    documentId,
    threadId,
    commentId,
    getPath: (id, ids) => {
      return getDocumentCommentsApiPath(
        DocumentCommentsApiPath.$THREAD_ID_COMMENT_ID,
        id,
        ids,
      );
    },
    options: { method: "DELETE" },
    response: z.null(),
  });
};

export { documentCommentDeleteAction };
