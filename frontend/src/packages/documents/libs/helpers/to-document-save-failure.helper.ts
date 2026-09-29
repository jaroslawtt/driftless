import { DocumentValidationRule } from "@shared/index";
import { type DocumentSaveFailure } from "../types/types";

const HTTP_FORBIDDEN = 403;
const HTTP_NOT_FOUND = 404;
const HTTP_CONTENT_TOO_LARGE = 413;
const HTTP_UNPROCESSABLE_ENTITY = 422;

// A failed save as the editor tells it apart. The backend refuses a body
// over its limit with a 413 and a document it cannot store with a 422:
// sending the same document again fails the same way, so the editor names
// the reason instead of offering Retry. A 403 (a viewer's save: the owner
// lowered the role while the page was open) and a 404 (the owner removed
// the member or deleted the document) mean this user may not save it any
// more (ADR-0008): saving stops. Anything else — the backend down, a 5xx,
// an answer that makes no sense — may pass on the next try.
const toDocumentSaveFailure = (
  statusCode: null | number,
  message: string,
): DocumentSaveFailure => {
  if (statusCode === HTTP_FORBIDDEN || statusCode === HTTP_NOT_FOUND) {
    return { status: "forbidden" };
  }

  if (statusCode === HTTP_CONTENT_TOO_LARGE) {
    return { status: "too-large" };
  }

  if (statusCode === HTTP_UNPROCESSABLE_ENTITY) {
    return { status: "invalid" };
  }

  return { status: "error", message };
};

// A payload the shared schema refused before anything was sent: the
// backend would answer it with a 422 too. Content over the backend's size
// limit is the likeliest cause, and the one the editor names.
const toRejectedPayloadFailure = (content: unknown): DocumentSaveFailure => {
  let size = 0;

  try {
    size = new TextEncoder().encode(JSON.stringify(content)).length;
  } catch {
    // Not serializable at all: not a size problem.
  }

  return size > DocumentValidationRule.CONTENT_MAX_BYTES
    ? { status: "too-large" }
    : { status: "invalid" };
};

export { toDocumentSaveFailure, toRejectedPayloadFailure };
