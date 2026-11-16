"use server";
import {
  DocumentCommentsApiPath,
  documentMentionableQueryValidationSchema,
  documentMentionableValidationSchema,
  type DocumentMentionableResponseDto,
} from "@shared/index";
import {
  getDocumentCommentsApiPath,
  requestDocumentComments,
} from "../helpers/helpers";
import { type DocumentCommentsActionResult } from "../types/types";
import { GENERIC_ERROR_MESSAGE } from "~/libs/packages/api/api";

// The people an "@" may name: GET /documents/:id/mentionable?q= (ADR-0021,
// decision 5). Open to every role with access, a viewer too; at most ten,
// no email. `q` is checked as the backend checks it. A 429 comes back as
// `rate-limited` with the seconds its `Retry-After` names.
const documentCommentsMentionableAction = async (
  documentId: string,
  q: string,
): Promise<DocumentCommentsActionResult<DocumentMentionableResponseDto>> => {
  const query = documentMentionableQueryValidationSchema.safeParse({ q });

  if (!query.success) {
    return {
      status: "error",
      reason: "invalid",
      message: GENERIC_ERROR_MESSAGE,
    };
  }

  const search = new URLSearchParams({ q: query.data.q });

  return await requestDocumentComments({
    documentId,
    getPath: (id) => {
      return `${getDocumentCommentsApiPath(DocumentCommentsApiPath.MENTIONABLE, id)}?${search.toString()}`;
    },
    options: { method: "GET" },
    response: documentMentionableValidationSchema,
  });
};

export { documentCommentsMentionableAction };
