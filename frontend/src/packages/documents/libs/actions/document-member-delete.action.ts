"use server";
import { DocumentsApiPath } from "@shared/index";
import { z } from "zod";
import {
  getDocumentSharingApiPath,
  requestDocumentSharing,
} from "../helpers/helpers";
import { type DocumentSharingDeleteActionResult } from "../types/types";

// "Remove" next to a member: DELETE /documents/:id/members/:userId, 204,
// the member loses access at once (ADR-0008).
const documentMemberDeleteAction = async (
  documentId: string,
  userId: string,
): Promise<DocumentSharingDeleteActionResult> => {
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
    options: { method: "DELETE" },
    response: z.null(),
  });
};

export { documentMemberDeleteAction };
