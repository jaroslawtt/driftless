"use server";
import {
  DocumentsApiPath,
  documentSharingResponseValidationSchema,
} from "@shared/index";
import {
  getDocumentSharingApiPath,
  requestDocumentSharing,
  toDocumentSharingMember,
} from "../helpers/helpers";
import { type DocumentSharingActionResult } from "../types/types";

// Opening the Share dialog: GET /documents/:id/sharing, the owner's view of
// the link and the members (ADR-0008). See requestDocumentSharing for the
// checks and the errors.
const documentSharingGetAction = async (
  documentId: string,
): Promise<DocumentSharingActionResult> => {
  return await requestDocumentSharing({
    documentId,
    getPath: (id) => {
      return getDocumentSharingApiPath(DocumentsApiPath.$ID_SHARING, id);
    },
    options: { method: "GET" },
    response: documentSharingResponseValidationSchema.transform(
      ({ link, members }) => ({
        link,
        members: members.map(toDocumentSharingMember),
      }),
    ),
  });
};

export { documentSharingGetAction };
