"use server";
import { AttachmentsApiPath } from "@shared/index";
import { z } from "zod";
import { getAttachmentsApiPath } from "../helpers/helpers";
import { requestAttachments } from "../helpers/request-attachments.helper";
import { type AttachmentsActionResult } from "../types/types";

// The owner's deletion: DELETE /documents/:id/attachments/:attachmentId,
// 204 (ADR-0022).
const attachmentDeleteAction = async (
  documentId: string,
  attachmentId: string,
): Promise<AttachmentsActionResult<null>> => {
  return await requestAttachments({
    documentId,
    attachmentId,
    getPath: (id, attachment) => {
      return getAttachmentsApiPath(
        AttachmentsApiPath.$ATTACHMENT_ID,
        id,
        attachment,
      );
    },
    options: { method: "DELETE" },
    response: z.null(),
  });
};

export { attachmentDeleteAction };
