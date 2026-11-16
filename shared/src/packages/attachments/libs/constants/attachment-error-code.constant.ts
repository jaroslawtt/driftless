// The machine-readable `code` of a refusal of an upload or a copy
// (ADR-0022, decision 8).
const AttachmentErrorCode = {
  // 413
  FILE_TOO_LARGE: "file-too-large",
  IMAGE_TOO_LARGE: "image-too-large",
  // 422
  INVALID_NAME: "invalid-name",
  INVALID_IMAGE: "invalid-image",
  IMAGE_DIMENSIONS: "image-dimensions",
  // 409
  DOCUMENT_LIMIT: "document-limit",
  OWNER_QUOTA: "owner-quota",
  // 503
  STORAGE_UNAVAILABLE: "storage-unavailable",
} as const;

export { AttachmentErrorCode };
