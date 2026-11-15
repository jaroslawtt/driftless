"use server";
import {
  DocumentCommentsApiPath,
  documentCommentThreadCreateValidationSchema,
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

// A new thread: POST /documents/:id/comments (ADR-0019). 201, or 200 with
// the same thread when `requestId` was already used. The body is checked as
// the backend checks it.
const documentCommentThreadCreateAction = async (
  documentId: string,
  payload: z.input<typeof documentCommentThreadCreateValidationSchema>,
): Promise<DocumentCommentsActionResult<DocumentCommentThreadDetailDto>> => {
  const request =
    documentCommentThreadCreateValidationSchema.safeParse(payload);

  if (!request.success) {
    return {
      status: "error",
      reason: "invalid",
      message: GENERIC_ERROR_MESSAGE,
    };
  }

  return await requestDocumentComments({
    documentId,
    getPath: (id) => {
      return getDocumentCommentsApiPath(DocumentCommentsApiPath.ROOT, id);
    },
    options: { method: "POST", body: request.data },
    response: documentCommentThreadDetailValidationSchema,
  });
};

export { documentCommentThreadCreateAction };
