type DocumentRestore = {
  // The owner who restored.
  actorId: string;
  documentId: string;
};

// Told after a restore committed and the room was released, only when this
// very call replaced the document (ADR-0021, decision 3.4): neither a stored
// retry of an operation nor `already-current` calls it. Called without
// `await`. The notifications package implements it and hands itself over by
// `setRestoreListener`.
interface IDocumentRestoreListener {
  onDocumentRestored(restore: DocumentRestore): Promise<void> | void;
}

export { type DocumentRestore, type IDocumentRestoreListener };
