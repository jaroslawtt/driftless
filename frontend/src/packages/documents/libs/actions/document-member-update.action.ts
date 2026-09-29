"use server";
import {
  DocumentsApiPath,
  documentMemberResponseValidationSchema,
  documentRoleUpdateValidationSchema,
} from "@shared/index";
import { type z } from "zod";
import {
  getDocumentSharingApiPath,
  requestDocumentSharing,
  toDocumentSharingMember,
} from "../helpers/helpers";
import { type DocumentMemberActionResult } from "../types/types";
import { GENERIC_ERROR_MESSAGE } from "~/libs/packages/api/api";

// A member's role changed in the Share dialog:
// PATCH /documents/:id/members/:userId { role } (ADR-0008). The role comes
// from the browser and is checked before it is sent.
const documentMemberUpdateAction = async (
  documentId: string,
  userId: string,
  payload: z.input<typeof documentRoleUpdateValidationSchema>,
): Promise<DocumentMemberActionResult> => {
  const request = documentRoleUpdateValidationSchema.safeParse(payload);

  if (!request.success) {
    return { status: "error", message: GENERIC_ERROR_MESSAGE };
  }

  return await requestDocumentSharing({
    documentId,
    userId,
    getPath: (id, member) => {
      return getDocumentSharingApiPath(
        DocumentsApiPath.$ID_MEMBERS_$USER_ID,
        id,
        member,
      );
    },
    options: { method: "PATCH", body: request.data },
    response: documentMemberResponseValidationSchema.transform(
      toDocumentSharingMember,
    ),
  });
};

export { documentMemberUpdateAction };
