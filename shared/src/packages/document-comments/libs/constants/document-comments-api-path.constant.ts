const DocumentCommentsApiPath = {
  ROOT: "/:id/comments",
  $THREAD_ID: "/:id/comments/:threadId",
  $THREAD_ID_COMMENTS: "/:id/comments/:threadId/comments",
  $THREAD_ID_COMMENT_ID: "/:id/comments/:threadId/comments/:commentId",
  $THREAD_ID_RESOLVE: "/:id/comments/:threadId/resolve",
  $THREAD_ID_REOPEN: "/:id/comments/:threadId/reopen",
  MENTIONABLE: "/:id/mentionable",
} as const;

export { DocumentCommentsApiPath };
