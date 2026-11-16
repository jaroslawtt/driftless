// The browser's address of the upload (no attachment id) and of a file: the
// route handlers of the Next app, never the backend (ADR-0022, decision 3).
// Kept in step with `config.matcher` of proxy.ts, which must not match them.
const getAttachmentUrl = (
  documentId: string,
  attachmentId?: string,
): string => {
  const base = `/api/documents/${encodeURIComponent(documentId)}/attachments`;

  return attachmentId === undefined
    ? base
    : `${base}/${encodeURIComponent(attachmentId)}`;
};

export { getAttachmentUrl };
