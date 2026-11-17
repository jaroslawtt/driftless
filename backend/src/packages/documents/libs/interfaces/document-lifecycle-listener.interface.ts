// Told by DocumentService when documents moved to Trash (ADR-0011,
// decision 6), after the change is committed. The collaboration package's
// room registry implements it and is handed to the service in that
// package's barrel, so documents never import collaboration. The promise
// settles once the rooms of those documents are closed and written.
interface IDocumentLifecycleListener {
  onDocumentsTrashed(documentIds: readonly string[]): Promise<void>;
  onDocumentsPurged(documentIds: readonly string[]): Promise<void>;
  // The documents are gone with their owner's account (ADR-0024, decision
  // 11), after that commit: their open rooms close with DOCUMENT_DELETED and
  // write nothing (there is no row left), unlike onDocumentsTrashed.
  onDocumentsDeleted(documentIds: readonly string[]): Promise<void>;
}

export { type IDocumentLifecycleListener };
