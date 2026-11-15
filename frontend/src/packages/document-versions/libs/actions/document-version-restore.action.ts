"use server";
import {
  DocumentVersionsApiPath,
  documentVersionRestoreResultValidationSchema,
  documentVersionRestoreValidationSchema,
  type DocumentVersionRestoreResponseDto,
} from "@shared/index";
import { type z } from "zod";
import {
  getDocumentVersionsApiPath,
  requestDocumentVersions,
} from "../helpers/helpers";
import { type DocumentVersionsActionResult } from "../types/types";
import { GENERIC_ERROR_MESSAGE } from "~/libs/packages/api/api";

// Step 2 of a restore (ADR-0017, decision 5): POST
// /documents/:id/versions/:versionId/restore { token, operationId }. The
// operation id names one attempt: the same id with the same token returns
// the stored result, so a retry after an unknown network result never
// replaces the document twice. The payload is checked as the backend checks
// it before anything is sent.
const documentVersionRestoreAction = async (
  documentId: string,
  versionId: string,
  payload: z.input<typeof documentVersionRestoreValidationSchema>,
): Promise<DocumentVersionsActionResult<DocumentVersionRestoreResponseDto>> => {
  const request = documentVersionRestoreValidationSchema.safeParse(payload);

  if (!request.success) {
    return {
      status: "error",
      reason: "invalid",
      message: GENERIC_ERROR_MESSAGE,
    };
  }

  return await requestDocumentVersions({
    documentId,
    versionId,
    getPath: (id, version) => {
      return getDocumentVersionsApiPath(
        DocumentVersionsApiPath.$VERSION_ID_RESTORE,
        id,
        version,
      );
    },
    options: { method: "POST", body: request.data },
    response: documentVersionRestoreResultValidationSchema,
  });
};

export { documentVersionRestoreAction };
