import { type AttachmentDto } from "@shared/index";
import { type AttachmentsActionResult } from "./attachments-action-result.type";

// What `uploadAttachment` settles with. Never rejects: a refusal, a lost
// connection and a cancel are all values.
type UploadAttachmentResult =
  | { status: "aborted" }
  | Exclude<AttachmentsActionResult<AttachmentDto>, { status: "success" }>
  | { status: "created"; attachment: AttachmentDto };

export { type UploadAttachmentResult };
