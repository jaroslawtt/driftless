import {
  ATTACHMENT_IMAGE_TYPES,
  AttachmentErrorCode,
  type AttachmentErrorCodeValue,
  AttachmentLimit,
} from "@shared/index";
import { type AttachmentsFailure } from "~/packages/attachments/libs/types/types";

const MB = 1024 * 1024;

const AttachmentMessage = {
  DRAFT: "Save the document first: make a change, then add the file.",
  OFFLINE: "Uploading isn't available without a connection.",
  VIEW_ONLY: "You can only view this document.",
  EMPTY: "The file is empty.",
  FILE_TOO_LARGE: `The file is larger than ${AttachmentLimit.FILE_MAX_BYTES / MB} MB.`,
  IMAGE_TOO_LARGE: `The picture is larger than ${AttachmentLimit.IMAGE_MAX_BYTES / MB} MB.`,
  IMAGE_UNREADABLE: "The picture is too large or can't be read.",
  INVALID_NAME: "The file name isn't valid.",
  DOCUMENT_LIMIT:
    "This document has too many attachments or no room left for more. Ask the owner to delete some.",
  OWNER_QUOTA:
    "The owner's storage for attachments is full. Delete attachments that are no longer needed.",
  STORAGE: "Couldn't save the file. Try again.",
  NETWORK: "No connection. The file wasn't uploaded.",
  RATE_LIMITED: "Too many uploads. Wait a moment and try again.",
  GONE: "You no longer have access to this document.",
  GENERIC: "The file wasn't uploaded.",
} as const;

const IMAGE_TYPES: readonly string[] = ATTACHMENT_IMAGE_TYPES;

// A refusal before anything is sent: an empty file, or one over the limits
// the server would refuse with 413 (a picture is told by the type the browser
// reports, the server by the first bytes). null: send it.
const getFileRefusal = (file: File): null | string => {
  if (file.size === 0) {
    return AttachmentMessage.EMPTY;
  }

  if (file.size > AttachmentLimit.FILE_MAX_BYTES) {
    return AttachmentMessage.FILE_TOO_LARGE;
  }

  if (
    IMAGE_TYPES.includes(file.type) &&
    file.size > AttachmentLimit.IMAGE_MAX_BYTES
  ) {
    return AttachmentMessage.IMAGE_TOO_LARGE;
  }

  return null;
};

const getCodeMessage = (code: AttachmentErrorCodeValue): string => {
  switch (code) {
    case AttachmentErrorCode.FILE_TOO_LARGE: {
      return AttachmentMessage.FILE_TOO_LARGE;
    }
    case AttachmentErrorCode.IMAGE_TOO_LARGE: {
      return AttachmentMessage.IMAGE_TOO_LARGE;
    }
    case AttachmentErrorCode.INVALID_NAME: {
      return AttachmentMessage.INVALID_NAME;
    }
    case AttachmentErrorCode.INVALID_IMAGE:
    case AttachmentErrorCode.IMAGE_DIMENSIONS: {
      return AttachmentMessage.IMAGE_UNREADABLE;
    }
    case AttachmentErrorCode.DOCUMENT_LIMIT: {
      return AttachmentMessage.DOCUMENT_LIMIT;
    }
    case AttachmentErrorCode.OWNER_QUOTA: {
      return AttachmentMessage.OWNER_QUOTA;
    }
    case AttachmentErrorCode.STORAGE_UNAVAILABLE: {
      return AttachmentMessage.STORAGE;
    }
    default: {
      const exhaustive: never = code;

      return exhaustive;
    }
  }
};

// The text of a refused upload or copy (ADR-0022, decision 8): by the
// backend's `code` when it names one, else by why the call failed. Never the
// backend's own message, which may name internals.
const getAttachmentMessage = (
  reason: AttachmentsFailure,
  code?: AttachmentErrorCodeValue,
): string => {
  if (code !== undefined) {
    return getCodeMessage(code);
  }

  switch (reason) {
    case "forbidden": {
      return AttachmentMessage.VIEW_ONLY;
    }
    case "not-found":
    case "unauthorized": {
      return AttachmentMessage.GONE;
    }
    case "rate-limited": {
      return AttachmentMessage.RATE_LIMITED;
    }
    case "unreachable": {
      return AttachmentMessage.NETWORK;
    }
    case "error":
    case "invalid":
    case "refused": {
      return AttachmentMessage.GENERIC;
    }
    default: {
      const exhaustive: never = reason;

      return exhaustive;
    }
  }
};

export { AttachmentMessage, getAttachmentMessage, getFileRefusal };
