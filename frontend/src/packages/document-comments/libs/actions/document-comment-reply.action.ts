"use server";
import {
  DocumentCommentsApiPath,
  documentCommentReplyValidationSchema,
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

// A reply: POST /documents/:id/comments/:threadId/comments (ADR-0019). The
// answer is the whole thread.
const documentCommentReplyAction = async (
  documentId: string,
  threadId: string,
  payload: z.input<typeof documentCommentReplyValidationSchema>,
): Promise<DocumentCommentsActionResult<DocumentCommentThreadDetailDto>> => {
  const request = documentCommentReplyValidationSchema.safeParse(payload);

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
    getPath: (id, ids) => {
      return getDocumentCommentsApiPath(
        DocumentCommentsApiPath.$THREAD_ID_COMMENTS,
        id,
        ids,
      );
    },
    options: { method: "POST", body: request.data },
    response: documentCommentThreadDetailValidationSchema,
  });
};

export { documentCommentReplyAction };
