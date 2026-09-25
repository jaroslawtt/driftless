// Bodies of the documents API's error answers: `{ message }`, and for the
// version conflict also the stored `version`.
const DocumentErrorMessage = {
  INVALID_PAYLOAD: "Invalid document payload",
  // GET /documents with a `page` or `pageSize` out of range or not a number.
  INVALID_QUERY: "Invalid page or page size",
  // One text for a document that does not exist and one that belongs to
  // someone else (ADR-0007, decision 6).
  NOT_FOUND: "Document not found",
  VERSION_CONFLICT: "The document was changed elsewhere",
} as const;

export { DocumentErrorMessage };
