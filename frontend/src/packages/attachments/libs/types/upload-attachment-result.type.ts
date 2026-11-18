import { type AttachmentDto } from "@shared/index";
import { type AttachmentsActionResult } from "./attachments-action-result.type";

// What `uploadAttachment` settles with. Never rejects: a refusal, a lost
// connection and a cancel are all values.
type UploadAttachmentResult =
  | { status: "aborted" }
  // `retryAfterSeconds` is the whole-number `Retry-After` of a 429, when it
  // carried one.
  | (Exclude<AttachmentsActionResult<AttachmentDto>, { status: "success" }> & {
      retryAfterSeconds?: number;
    })
  | { status: "created"; attachment: AttachmentDto };

export { type UploadAttachmentResult };
