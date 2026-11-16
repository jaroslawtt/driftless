const AttachmentsApiPath = {
  ROOT: "/:id/attachments",
  COPY: "/:id/attachments/copy",
  $ATTACHMENT_ID: "/:id/attachments/:attachmentId",
} as const;

export { AttachmentsApiPath };
