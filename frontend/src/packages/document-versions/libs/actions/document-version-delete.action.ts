"use server";
import { DocumentVersionsApiPath } from "@shared/index";
import { z } from "zod";
import {
  getDocumentVersionsApiPath,
  requestDocumentVersions,
} from "../helpers/helpers";
import { type DocumentVersionsActionResult } from "../types/types";

// The owner's deletion of a named or before-restore version:
// DELETE /documents/:id/versions/:versionId { confirm: true }, 204
// (ADR-0017). The confirmation is part of the call, never a default.
const documentVersionDeleteAction = async (
  documentId: string,
  versionId: string,
): Promise<DocumentVersionsActionResult<null>> => {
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
    options: { method: "DELETE", body: { confirm: true } },
    response: z.null(),
  });
};

export { documentVersionDeleteAction };
