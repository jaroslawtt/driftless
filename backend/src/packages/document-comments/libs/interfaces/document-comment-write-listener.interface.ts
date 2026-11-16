type DocumentCommentWrite = {
  // Whom this write mentioned for the first time: all of them on a create,
  // the difference on an edit. Empty until the mentions exist (ticket 04).
  addedMentionIds: readonly string[];
  authorId: string;
  commentId: string;
  documentId: string;
  kind: "edit" | "reply" | "thread";
  threadId: string;
};

// Told after a commit that a comment was written: a new thread, a new reply or
// an edit (ADR-0021, decision 3.3). Called without `await`, only for a write
// that happened (not for the repeat of a request already applied). The
// notifications package implements it and hands itself over by
// `setWriteListener`. `IDocumentCommentListener` stays the room registry's.
interface IDocumentCommentWriteListener {
  onCommentWritten(write: DocumentCommentWrite): Promise<void> | void;
}

export { type DocumentCommentWrite, type IDocumentCommentWriteListener };
