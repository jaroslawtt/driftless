import { DocumentCommentErrorCode } from "@shared/index";

type DocumentCommentErrorKind =
  | "comment-not-found"
  | "forbidden"
  | "invalid-anchor"
  | "not-found"
  | "rate-limited"
  | "thread-not-found";

type DocumentCommentRefusal =
  (typeof DocumentCommentErrorCode)[keyof typeof DocumentCommentErrorCode];

const messages = {
  "comment-not-found": "Comment not found",
  forbidden: "You do not have permission to do this with the comment",
  "invalid-anchor": "Invalid comment anchor",
  "not-found": "Document not found",
  "rate-limited": "Too many comment changes; try again shortly",
  "thread-not-found": "Comment thread not found",
  [DocumentCommentErrorCode.GENERATION_CHANGED]:
    "The document was restored since this page was opened; reload it",
  [DocumentCommentErrorCode.THREAD_LIMIT]:
    "This document has the most open comment threads; resolve or delete some first",
  [DocumentCommentErrorCode.TOTAL_LIMIT]:
    "This document has the most comment threads; delete some first",
  [DocumentCommentErrorCode.COMMENT_LIMIT]: "This thread has the most comments",
  [DocumentCommentErrorCode.THREAD_RESOLVED]:
    "This thread is resolved; reopen it to reply",
  [DocumentCommentErrorCode.OPERATION_CONFLICT]:
    "This request id was already used for another comment",
} as const;

// A refusal of a comment operation. `code` is a plain kind (404, 403, 422,
// 429) or one of ADR-0019's 409 codes. Services know nothing about HTTP.
class DocumentCommentError extends Error {
  public readonly code: DocumentCommentErrorKind | DocumentCommentRefusal;

  public constructor(code: DocumentCommentError["code"]) {
    super(messages[code]);
    this.code = code;
  }
}

export { DocumentCommentError };
