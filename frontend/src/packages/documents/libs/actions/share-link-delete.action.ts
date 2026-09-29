"use server";
import { DocumentsApiPath } from "@shared/index";
import { z } from "zod";
import {
  getDocumentSharingApiPath,
  requestDocumentSharing,
} from "../helpers/helpers";
import { type DocumentSharingDeleteActionResult } from "../types/types";

// "Anyone with the link" turned off: DELETE /documents/:id/share-link, 204.
// No one can join by the old link any more; members keep their access
// (ADR-0008).
const shareLinkDeleteAction = async (
  documentId: string,
): Promise<DocumentSharingDeleteActionResult> => {
  return await requestDocumentSharing({
    documentId,
    getPath: (id) => {
      return getDocumentSharingApiPath(DocumentsApiPath.$ID_SHARE_LINK, id);
    },
    options: { method: "DELETE" },
    response: z.null(),
  });
};

export { shareLinkDeleteAction };
