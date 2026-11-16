"use server";
import {
  AttachmentsApiPath,
  attachmentListValidationSchema,
  type AttachmentListResponseDto,
} from "@shared/index";
import { getAttachmentsApiPath } from "../helpers/helpers";
import { requestAttachments } from "../helpers/request-attachments.helper";
import { type AttachmentsActionResult } from "../types/types";

// The document's attachments: GET /documents/:id/attachments (ADR-0022),
// every role with access.
const attachmentsListAction = async (
  documentId: string,
): Promise<AttachmentsActionResult<AttachmentListResponseDto>> => {
  return await requestAttachments({
    documentId,
    getPath: (id) => {
      return getAttachmentsApiPath(AttachmentsApiPath.ROOT, id);
    },
    options: { method: "GET" },
    response: attachmentListValidationSchema,
  });
};

export { attachmentsListAction };
