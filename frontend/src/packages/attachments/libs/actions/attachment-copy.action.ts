"use server";
import {
  AttachmentsApiPath,
  attachmentValidationSchema,
  type AttachmentDto,
} from "@shared/index";
import { getAttachmentsApiPath } from "../helpers/helpers";
import { requestAttachments } from "../helpers/request-attachments.helper";
import { type AttachmentsActionResult } from "../types/types";

// A copy of an attachment the caller can read into this document (a pasted
// picture): POST /documents/:id/attachments/copy { sourceAttachmentId }, 201
// (ADR-0022). The source id is checked as a UUID before the request.
const attachmentCopyAction = async (
  documentId: string,
  sourceAttachmentId: string,
): Promise<AttachmentsActionResult<AttachmentDto>> => {
  return await requestAttachments({
    documentId,
    attachmentId: sourceAttachmentId,
    getPath: (id) => {
      return getAttachmentsApiPath(AttachmentsApiPath.COPY, id);
    },
    options: { method: "POST", body: { sourceAttachmentId } },
    response: attachmentValidationSchema,
  });
};

export { attachmentCopyAction };
