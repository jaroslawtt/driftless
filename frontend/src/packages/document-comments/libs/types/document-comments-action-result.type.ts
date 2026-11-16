// Why a comment call was refused (ADR-0019, "API"). `not-found` and
// `forbidden` mean the caller's access to the document, the thread or the
// comment is gone or lower than the call needs. The 409 codes of the server
// each have a reason of their own: `generation-changed` (the document was
// restored since the page's Y.Doc was made), `thread-limit`, `total-limit`,
// `comment-limit`, `thread-resolved` (a reply to a resolved thread) and
// `operation-conflict` (the same request id with another body).
// `invalid-mention` is the 422 `code` of ADR-0021, decision 5: someone the
// comment mentions cannot read the document now (the answer names nobody).
// `rate-limited` is the 429 of the writes' bucket, `invalid` a body or id the
// schema or the backend refuses (413, 422), `error` anything else, and
// `unreachable` a call whose outcome is unknown (the backend was not reached,
// or the answer was lost): a retry keeps its request id.
type DocumentCommentsFailure =
  | "comment-limit"
  | "error"
  | "forbidden"
  | "generation-changed"
  | "invalid"
  | "invalid-mention"
  | "not-found"
  | "operation-conflict"
  | "rate-limited"
  | "thread-limit"
  | "thread-resolved"
  | "total-limit"
  | "unreachable";

type DocumentCommentsActionResult<T> =
  | {
      status: "error";
      reason: DocumentCommentsFailure;
      message: string;
      // The seconds a 429 asks to wait, when its `Retry-After` names them.
      retryAfterSeconds?: number;
    }
  | { status: "success"; data: T };

export { type DocumentCommentsActionResult, type DocumentCommentsFailure };
