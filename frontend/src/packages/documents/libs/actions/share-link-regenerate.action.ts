"use server";
import {
  DocumentsApiPath,
  shareLinkResponseValidationSchema,
} from "@shared/index";
import {
  getDocumentSharingApiPath,
  requestDocumentSharing,
} from "../helpers/helpers";
import { type ShareLinkActionResult } from "../types/types";

// "Reset link": POST /documents/:id/share-link/regenerate gives the link a
// new token with the same role; the old one stops letting anyone join
// (ADR-0008).
const shareLinkRegenerateAction = async (
  documentId: string,
): Promise<ShareLinkActionResult> => {
  return await requestDocumentSharing({
    documentId,
    getPath: (id) => {
      return getDocumentSharingApiPath(
        DocumentsApiPath.$ID_SHARE_LINK_REGENERATE,
        id,
      );
    },
    options: { method: "POST" },
    response: shareLinkResponseValidationSchema,
  });
};

export { shareLinkRegenerateAction };
