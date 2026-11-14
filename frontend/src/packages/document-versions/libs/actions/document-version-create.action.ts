"use server";
import {
  DocumentVersionsApiPath,
  documentVersionCreateValidationSchema,
  documentVersionDetailValidationSchema,
  type DocumentVersionDetailResponseDto,
} from "@shared/index";
import { type z } from "zod";
import {
  getDocumentVersionsApiPath,
  requestDocumentVersions,
} from "../helpers/helpers";
import { type DocumentVersionsActionResult } from "../types/types";
import { GENERIC_ERROR_MESSAGE } from "~/libs/packages/api/api";

// A named checkpoint: POST /documents/:id/versions { name } (ADR-0017).
// The name is checked as the backend checks it (trimmed, 1-120 characters)
// and the created version comes back with its detail.
const documentVersionCreateAction = async (
  documentId: string,
  payload: z.input<typeof documentVersionCreateValidationSchema>,
): Promise<DocumentVersionsActionResult<DocumentVersionDetailResponseDto>> => {
  const request = documentVersionCreateValidationSchema.safeParse(payload);

  if (!request.success) {
    return {
      status: "error",
      reason: "invalid",
      message: GENERIC_ERROR_MESSAGE,
    };
  }

  return await requestDocumentVersions({
    documentId,
    getPath: (id) => {
      return getDocumentVersionsApiPath(DocumentVersionsApiPath.ROOT, id);
    },
    options: { method: "POST", body: request.data },
    response: documentVersionDetailValidationSchema,
  });
};

export { documentVersionCreateAction };
