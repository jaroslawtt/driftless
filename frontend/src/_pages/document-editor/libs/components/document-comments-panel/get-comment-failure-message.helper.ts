import { type DocumentCommentsFailure } from "~/packages/document-comments/document-comments";

const MESSAGES: Partial<Record<DocumentCommentsFailure, string>> = {
  "generation-changed": "This document was restored. Select the text again.",
  "operation-conflict":
    "This comment was changed after an earlier attempt. Check the thread, then send it again.",
  "rate-limited": "You're commenting too fast. Wait a moment and try again.",
  "thread-resolved": "This thread is resolved. Reopen it to reply.",
  unreachable:
    "Couldn't reach the server, so the comment may not have been sent. Try again: it is sent at most once.",
};

// What the panel says about a refused call. The server's own message is
// kept for the refusals only it can explain (a limit, a permission).
const getCommentFailureMessage = (
  reason: DocumentCommentsFailure,
  message: string,
): string => {
  return MESSAGES[reason] ?? message;
};

export { getCommentFailureMessage };
