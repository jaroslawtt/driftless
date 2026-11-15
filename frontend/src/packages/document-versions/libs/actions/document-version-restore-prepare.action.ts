"use server";
import {
  DocumentVersionsApiPath,
  documentVersionRestorePreparationValidationSchema,
  type DocumentVersionRestorePreparationResponseDto,
} from "@shared/index";
import {
  getDocumentVersionsApiPath,
  requestDocumentVersions,
} from "../helpers/helpers";
import { type DocumentVersionsActionResult } from "../types/types";

// Step 1 of a restore (ADR-0017, decision 5): POST
// /documents/:id/versions/restore-preparation, owner only. The server
// flushes the room and answers with the current content, the document's
// generation and an opaque token (5 minutes, in the server's memory) that
// binds the confirmation to this moment; nothing is changed yet.
const documentVersionRestorePrepareAction = async (
  documentId: string,
): Promise<
  DocumentVersionsActionResult<DocumentVersionRestorePreparationResponseDto>
> => {
  return await requestDocumentVersions({
    documentId,
    getPath: (id) => {
      return getDocumentVersionsApiPath(
        DocumentVersionsApiPath.RESTORE_PREPARATION,
        id,
      );
    },
    options: { method: "POST" },
    response: documentVersionRestorePreparationValidationSchema,
  });
};

export { documentVersionRestorePrepareAction };
