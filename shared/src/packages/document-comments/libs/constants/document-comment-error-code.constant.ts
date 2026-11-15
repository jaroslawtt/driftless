// The machine-readable `code` of a 409 on a comment route (ADR-0019, "API").
const DocumentCommentErrorCode = {
  // The thread's generation is not the document's current one.
  GENERATION_CHANGED: "generation-changed",
  // 200 open threads (also on reopen).
  THREAD_LIMIT: "thread-limit",
  // 1000 threads in all.
  TOTAL_LIMIT: "total-limit",
  // 100 comments in the thread.
  COMMENT_LIMIT: "comment-limit",
  // A reply to a resolved thread: reopen it first.
  THREAD_RESOLVED: "thread-resolved",
  // The same requestId with another body.
  OPERATION_CONFLICT: "operation-conflict",
} as const;

export { DocumentCommentErrorCode };
