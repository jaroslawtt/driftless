import { ApiPath, AttachmentsApiPath } from "@shared/index";

type AttachmentsPath =
  | typeof AttachmentsApiPath.$ATTACHMENT_ID
  | typeof AttachmentsApiPath.COPY
  | typeof AttachmentsApiPath.ROOT;

// The backend path of an attachment route with the ids filled in. Both ids
// come from the browser, so both are encoded: each stays one path segment.
const getAttachmentsApiPath = (
  path: AttachmentsPath,
  documentId: string,
  attachmentId = "",
): string => {
  return `${ApiPath.DOCUMENTS}${path
    .replace(":id", encodeURIComponent(documentId))
    .replace(":attachmentId", encodeURIComponent(attachmentId))}`;
};

export { getAttachmentsApiPath };
