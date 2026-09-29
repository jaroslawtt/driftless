"use server";
import {
  DocumentsApiPath,
  documentRoleUpdateValidationSchema,
  shareLinkResponseValidationSchema,
} from "@shared/index";
import { type z } from "zod";
import {
  getDocumentSharingApiPath,
  requestDocumentSharing,
} from "../helpers/helpers";
import { type ShareLinkActionResult } from "../types/types";
import { GENERIC_ERROR_MESSAGE } from "~/libs/packages/api/api";

// "Anyone with the link" turned on, or the link's role changed:
// PUT /documents/:id/share-link { role }. The backend creates the link or
// keeps its token and changes the role (ADR-0008). The role comes from the
// browser and is checked before it is sent.
const shareLinkUpdateAction = async (
  documentId: string,
  payload: z.input<typeof documentRoleUpdateValidationSchema>,
): Promise<ShareLinkActionResult> => {
  const request = documentRoleUpdateValidationSchema.safeParse(payload);

  if (!request.success) {
    return { status: "error", message: GENERIC_ERROR_MESSAGE };
  }

  return await requestDocumentSharing({
    documentId,
    getPath: (id) => {
      return getDocumentSharingApiPath(DocumentsApiPath.$ID_SHARE_LINK, id);
    },
    options: { method: "PUT", body: request.data },
    response: shareLinkResponseValidationSchema,
  });
};

export { shareLinkUpdateAction };
