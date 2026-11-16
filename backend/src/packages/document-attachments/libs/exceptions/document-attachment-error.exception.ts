import { AttachmentErrorCode } from "@shared/index";

type AttachmentErrorKind =
  | "bad-length"
  | "forbidden"
  | "length-required"
  | "not-found"
  | "rate-limited";

type AttachmentRefusal =
  (typeof AttachmentErrorCode)[keyof typeof AttachmentErrorCode];

const messages = {
  "bad-length": "The request body does not match its Content-Length",
  forbidden: "You do not have permission to do this with the attachment",
  "length-required": "Content-Length is required",
  "not-found": "Attachment not found",
  "rate-limited": "Too many attachment changes; try again shortly",
  [AttachmentErrorCode.FILE_TOO_LARGE]: "The file is too large",
  [AttachmentErrorCode.IMAGE_TOO_LARGE]: "The image is too large",
  [AttachmentErrorCode.INVALID_NAME]: "The file name is not valid",
  [AttachmentErrorCode.INVALID_IMAGE]: "The image cannot be read",
  [AttachmentErrorCode.IMAGE_DIMENSIONS]: "The image is too large in pixels",
  [AttachmentErrorCode.DOCUMENT_LIMIT]:
    "This document has the most attachments it can hold; delete some first",
  [AttachmentErrorCode.OWNER_QUOTA]:
    "The document owner's attachment storage is full",
  [AttachmentErrorCode.STORAGE_UNAVAILABLE]:
    "The file could not be stored; try again later",
} as const;

// A refusal of an attachment operation. Services know nothing about HTTP:
// the controller maps `code` to a status. `retryAfterSeconds` is set for
// "rate-limited".
class DocumentAttachmentError extends Error {
  public readonly code: AttachmentErrorKind | AttachmentRefusal;

  public readonly retryAfterSeconds: number | undefined;

  public constructor(
    code: DocumentAttachmentError["code"],
    retryAfterSeconds?: number,
  ) {
    super(messages[code]);
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export { DocumentAttachmentError };
