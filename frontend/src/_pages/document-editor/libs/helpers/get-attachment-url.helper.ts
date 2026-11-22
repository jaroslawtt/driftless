import { type AttachmentSource } from "../types/types";

// The address the Next bridge serves an attachment on (ADR-0022, decision 3;
// ADR-0029, decision 5): the mirror of the backend's GET
// /documents/:id/attachments/:attachmentId, or, on a published page, of GET
// /published/:token/attachments/:attachmentId. It holds no name, type or
// extension.
const getAttachmentUrl = (
  source: AttachmentSource,
  attachmentId: string,
): string => {
  switch (source.kind) {
    case "document": {
      return `/api/documents/${source.documentId}/attachments/${attachmentId}`;
    }
    case "publication": {
      return `/api/published/${source.token}/attachments/${attachmentId}`;
    }
    default: {
      const exhaustive: never = source;

      return exhaustive;
    }
  }
};

// The source a node draws from: the page's document once a new document's
// first edit made it known (the node's storage, set by
// setAttachmentDocumentId), else the option the extension list was built with.
const resolveAttachmentSource = (
  storedDocumentId: null | string,
  optionSource: AttachmentSource | null,
): AttachmentSource | null => {
  return storedDocumentId === null
    ? optionSource
    : { kind: "document", documentId: storedDocumentId };
};

// The source of a page that shows a stored document; a draft has no id yet.
const getDocumentSource = (
  documentId: null | string,
): AttachmentSource | null => {
  return documentId === null ? null : { kind: "document", documentId };
};

export { getAttachmentUrl, getDocumentSource, resolveAttachmentSource };
