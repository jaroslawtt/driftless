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
// `nextCursor` (or a history sequence, to ask for the version before it),
// checked as the backend checks it; `pageSize` is the backend's own bound.
const documentVersionsListAction = async (
  documentId: string,
  before?: string,
  pageSize?: number,
): Promise<DocumentVersionsActionResult<DocumentVersionListResponseDto>> => {
  const query = documentVersionListQueryValidationSchema.safeParse({
    ...(before === undefined ? {} : { before }),
    ...(pageSize === undefined ? {} : { pageSize }),
  });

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

  if (pageSize !== undefined) {
    search.set("pageSize", String(query.data.pageSize));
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
