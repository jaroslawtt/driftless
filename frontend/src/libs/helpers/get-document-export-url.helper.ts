import { type DocumentExportFormatValue } from "@shared/index";

// The address the Next bridge serves one document's export on (ADR-0025,
// decision 8): the mirror of the backend's GET /documents/:id/export. With
// `isPreflight` the same route only runs the checks and answers 204.
const getDocumentExportUrl = (
  id: string,
  format: DocumentExportFormatValue,
  isPreflight = false,
): string => {
  const query = new URLSearchParams({ format });

  if (isPreflight) {
    query.set("preflight", "1");
  }

  return `/api/documents/${encodeURIComponent(id)}/export?${query.toString()}`;
};

export { getDocumentExportUrl };
