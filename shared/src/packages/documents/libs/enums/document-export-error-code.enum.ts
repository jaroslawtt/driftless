// The machine-readable `code` of an export refusal (ADR-0025, decision 7).
// 404, 422 and 429 have none.
const DocumentExportErrorCode = {
  // 409: the document is in Trash and its owner asked for it alone.
  DOCUMENT_IN_TRASH: "document-in-trash",
  // 409: this user already has a set export running.
  EXPORT_IN_PROGRESS: "export-in-progress",
  // 503: the process already runs as many set exports as it allows.
  EXPORT_BUSY: "export-busy",
  // 503: Bun older than 1.4.0 cannot stream a set safely (decision 6).
  EXPORT_UNAVAILABLE: "export-unavailable",
} as const;

export { DocumentExportErrorCode };
