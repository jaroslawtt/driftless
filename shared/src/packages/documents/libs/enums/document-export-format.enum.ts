// The `format` of GET /documents/:id/export (ADR-0025, decision 8): values of
// the query, not file extensions. PDF is not a backend format: it is the
// print page of the frontend.
const DocumentExportFormat = {
  MARKDOWN: "markdown",
  HTML: "html",
} as const;

export { DocumentExportFormat };
