type DocumentCommentChange = {
  documentId: string;
  threadId: string;
  // The thread's version after the change; the next one for a deleted thread.
  version: number;
  deleted: boolean;
};

// Told by DocumentCommentService after a thread's change is committed
// (ADR-0019, decision 3). The collaboration barrel hands its room registry
// over by `setChangeListener` (ticket 03), so this package never imports
// collaboration.
interface IDocumentCommentListener {
  onCommentThreadChanged(change: DocumentCommentChange): Promise<void> | void;
}

export { type DocumentCommentChange, type IDocumentCommentListener };
