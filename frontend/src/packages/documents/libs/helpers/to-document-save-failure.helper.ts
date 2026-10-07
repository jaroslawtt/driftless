import { DocumentValidationRule } from "@shared/index";
import { type DocumentSaveFailure } from "../types/types";

const HTTP_CONTENT_TOO_LARGE = 413;
const HTTP_UNPROCESSABLE_ENTITY = 422;

// A failed create as the editor tells it apart. The backend refuses a body
// over its limit with a 413 and a document it cannot store with a 422:
// sending the same document again fails the same way, so the editor names
// the reason instead of offering Retry. Anything else — the backend down, a
// 5xx, an answer that makes no sense — may pass on the next try.
const toDocumentSaveFailure = (
  statusCode: null | number,
  message: string,
): DocumentSaveFailure => {
  if (statusCode === HTTP_CONTENT_TOO_LARGE) {
    return { status: "too-large" };
  }

  if (statusCode === HTTP_UNPROCESSABLE_ENTITY) {
    return { status: "invalid" };
  }

  return { status: "error", message };
};

// A payload the shared schema refused before anything was sent: the
// backend would answer it with a 422 too. A state over the length limit is
// the likeliest cause, and the one the editor names. The payload is
// whatever the action was called with, not even an object perhaps.
const toRejectedPayloadFailure = (payload: unknown): DocumentSaveFailure => {
  const state =
    typeof payload === "object" && payload !== null && "state" in payload
      ? payload.state
      : null;

  return typeof state === "string" &&
    state.length > DocumentValidationRule.STATE_MAX_LENGTH
    ? { status: "too-large" }
    : { status: "invalid" };
};

export { toDocumentSaveFailure, toRejectedPayloadFailure };
