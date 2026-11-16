const AttachmentKind = {
  IMAGE: "image",
  FILE: "file",
} as const;

// The only types served inline as pictures. SVG is not among them: it runs
// scripts on our origin (ADR-0022, decision 7).
const ATTACHMENT_IMAGE_TYPES = [
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
] as const;

// What any other file is called.
const ATTACHMENT_FILE_TYPE = "application/octet-stream";

// The request header that names the upload (UTF-8, percent-encoded).
const ATTACHMENT_NAME_HEADER = "X-Attachment-Name";

export {
  ATTACHMENT_FILE_TYPE,
  ATTACHMENT_IMAGE_TYPES,
  ATTACHMENT_NAME_HEADER,
  AttachmentKind,
};
