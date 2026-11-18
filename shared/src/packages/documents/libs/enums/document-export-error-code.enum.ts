// The machine-readable `code` of an export refusal (ADR-0025, decision 7).
// 404, 422 and 429 have none.
const DocumentExportErrorCode = {
  // 409: the document is in Trash and its owner asked for it alone.
  DOCUMENT_IN_TRASH: "document-in-trash",
} as const;

export { DocumentExportErrorCode };
