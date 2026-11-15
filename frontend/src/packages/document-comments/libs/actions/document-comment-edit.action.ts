"use server";
import {
  DocumentCommentsApiPath,
  documentCommentEditValidationSchema,
  documentCommentThreadDetailValidationSchema,
  type DocumentCommentThreadDetailDto,
} from "@shared/index";
import { type z } from "zod";
import {
  getDocumentCommentsApiPath,
  requestDocumentComments,
} from "../helpers/helpers";
import { type DocumentCommentsActionResult } from "../types/types";
import { GENERIC_ERROR_MESSAGE } from "~/libs/packages/api/api";

// The author's edit: PATCH /documents/:id/comments/:threadId/comments/
// :commentId { body } (ADR-0019). The answer is the whole thread.
const documentCommentEditAction = async (
  documentId: string,
  threadId: string,
  commentId: string,
  payload: z.input<typeof documentCommentEditValidationSchema>,
): Promise<DocumentCommentsActionResult<DocumentCommentThreadDetailDto>> => {
  const request = documentCommentEditValidationSchema.safeParse(payload);

  if (!request.success) {
    return {
      status: "error",
      reason: "invalid",
      message: GENERIC_ERROR_MESSAGE,
    };
  }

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
    options: { method: "PATCH", body: request.data },
    response: documentCommentThreadDetailValidationSchema,
  });
};

export { documentCommentEditAction };
