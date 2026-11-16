// The address the Next bridge serves an attachment on (ADR-0022, decision 3):
// the mirror of the backend's GET /documents/:id/attachments/:attachmentId.
// It holds no name, type or extension.
const getAttachmentUrl = (documentId: string, attachmentId: string): string => {
  return `/api/documents/${documentId}/attachments/${attachmentId}`;
};

export { getAttachmentUrl };
