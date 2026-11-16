// Client components import this barrel, so it holds only server actions
// (references in the browser), the browser's upload and types. The file's
// bytes do not go through actions (they cut a body at 2 MB): an upload is
// `uploadAttachment` over the route handler `app/api/documents/[documentId]/
// attachments`, a download is that handler's `…/[attachmentId]` URL
// (`getAttachmentUrl`), ADR-0022, decision 2.
export {
  attachmentCopyAction,
  attachmentDeleteAction,
  attachmentsListAction,
} from "./libs/actions/actions";
export {
  getAttachmentUrl,
  uploadAttachment,
  type UploadAttachmentOptions,
} from "./libs/helpers/helpers";
export {
  type AttachmentsActionResult,
  type AttachmentsFailure,
  type UploadAttachmentResult,
} from "./libs/types/types";
