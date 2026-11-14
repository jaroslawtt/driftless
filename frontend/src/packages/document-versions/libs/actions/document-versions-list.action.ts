"use server";
import {
  DocumentVersionsApiPath,
  documentVersionListQueryValidationSchema,
  documentVersionListValidationSchema,
  type DocumentVersionListResponseDto,
} from "@shared/index";
import {
  getDocumentVersionsApiPath,
  requestDocumentVersions,
} from "../helpers/helpers";
import { type DocumentVersionsActionResult } from "../types/types";
import { GENERIC_ERROR_MESSAGE } from "~/libs/packages/api/api";

// One page of the timeline: GET /documents/:id/versions?before=&pageSize=,
// metadata only, newest first (ADR-0017). `before` is the previous page's
// `nextCursor`, checked as the backend checks it.
const documentVersionsListAction = async (
  documentId: string,
  before?: string,
): Promise<DocumentVersionsActionResult<DocumentVersionListResponseDto>> => {
  const query = documentVersionListQueryValidationSchema.safeParse(
    before === undefined ? {} : { before },
  );

  if (!query.success) {
    return {
      status: "error",
      reason: "invalid",
      message: GENERIC_ERROR_MESSAGE,
    };
  }

  const search = new URLSearchParams();

  if (query.data.before !== undefined) {
    search.set("before", query.data.before);
  }

  const queryString = search.size === 0 ? "" : `?${search.toString()}`;

  return await requestDocumentVersions({
    documentId,
    getPath: (id) => {
      return `${getDocumentVersionsApiPath(DocumentVersionsApiPath.ROOT, id)}${queryString}`;
    },
    options: { method: "GET" },
    response: documentVersionListValidationSchema,
  });
};

export { documentVersionsListAction };
