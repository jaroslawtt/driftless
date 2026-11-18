import { AttachmentLimit } from "@shared/index";
import { type ImportAttachment } from "../../../import-document/libs/types/types";

const MIB = 1024 * 1024;

// A document takes `AttachmentLimit.PER_DOCUMENT_COUNT` attachments and
// `PER_DOCUMENT_BYTES` of them (ADR-0022). The import knows both before it
// creates anything, so a file over either is refused whole, before
// POST /documents (ADR-0025, decision 5). Only attachments with bytes count:
// the rest are never uploaded. null: the file fits.
const getAttachmentLimitRefusal = (
  attachments: readonly ImportAttachment[],
): null | string => {
  const uploadable = attachments.filter((entry) => entry.bytes !== null);
  const bytes = uploadable.reduce(
    (total, entry) => total + (entry.bytes?.byteLength ?? 0),
    0,
  );

  if (uploadable.length > AttachmentLimit.PER_DOCUMENT_COUNT) {
    return `This file holds ${String(uploadable.length)} pictures and files; a document takes up to ${String(AttachmentLimit.PER_DOCUMENT_COUNT)}`;
  }

  if (bytes > AttachmentLimit.PER_DOCUMENT_BYTES) {
    return `The pictures and files in this file are larger than ${String(AttachmentLimit.PER_DOCUMENT_BYTES / MIB)} MiB, the most a document takes`;
  }

  return null;
};

export { getAttachmentLimitRefusal };
