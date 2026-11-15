"use server";
import {
  DocumentCommentsApiPath,
  documentCommentListQueryValidationSchema,
  documentCommentListValidationSchema,
  type DocumentCommentListResponseDto,
  type DocumentCommentStatusValue,
} from "@shared/index";
import {
  getDocumentCommentsApiPath,
  requestDocumentComments,
} from "../helpers/helpers";
import { type DocumentCommentsActionResult } from "../types/types";
import { GENERIC_ERROR_MESSAGE } from "~/libs/packages/api/api";

// GET /documents/:id/comments?status=&before= (ADR-0019, "API"): every open
// thread at once, or a page of resolved ones, `before` being the previous
// page's `nextCursor`. The query is checked as the backend checks it.
const documentCommentsListAction = async (
  documentId: string,
  status: DocumentCommentStatusValue,
  before?: string,
): Promise<DocumentCommentsActionResult<DocumentCommentListResponseDto>> => {
  const query = documentCommentListQueryValidationSchema.safeParse(
    before === undefined ? { status } : { status, before },
  );

  if (!query.success) {
    return {
      status: "error",
      reason: "invalid",
      message: GENERIC_ERROR_MESSAGE,
    };
  }

  const search = new URLSearchParams({ status: query.data.status });

  if (query.data.before !== undefined) {
    search.set("before", query.data.before);
  }

  return await requestDocumentComments({
    documentId,
    getPath: (id) => {
      return `${getDocumentCommentsApiPath(DocumentCommentsApiPath.ROOT, id)}?${search.toString()}`;
    },
    options: { method: "GET" },
    response: documentCommentListValidationSchema,
  });
};

export { documentCommentsListAction };
