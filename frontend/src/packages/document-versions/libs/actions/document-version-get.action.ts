"use server";
import {
  DocumentVersionsApiPath,
  documentVersionDetailValidationSchema,
  type DocumentVersionDetailResponseDto,
} from "@shared/index";
import {
  getDocumentVersionsApiPath,
  requestDocumentVersions,
} from "../helpers/helpers";
import { type DocumentVersionsActionResult } from "../types/types";

// One version for a read-only preview: GET /documents/:id/versions/:versionId
// (ADR-0017). An incompatible version answers metadata only.
const documentVersionGetAction = async (
  documentId: string,
  versionId: string,
): Promise<DocumentVersionsActionResult<DocumentVersionDetailResponseDto>> => {
  return await requestDocumentVersions({
    documentId,
    versionId,
    getPath: (id, version) => {
      return getDocumentVersionsApiPath(
        DocumentVersionsApiPath.$VERSION_ID,
        id,
        version,
      );
    },
    options: { method: "GET" },
    response: documentVersionDetailValidationSchema,
  });
};

export { documentVersionGetAction };
