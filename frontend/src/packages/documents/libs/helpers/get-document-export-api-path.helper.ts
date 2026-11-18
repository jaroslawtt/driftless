import { ApiPath, DocumentsApiPath } from "@shared/index";

// The backend path of one document's export, GET /documents/:id/export. The
// id comes from the browser, so it is encoded: it stays one path segment.
const getDocumentExportApiPath = (id: string): string => {
  return `${ApiPath.DOCUMENTS}${DocumentsApiPath.$ID_EXPORT.replace(
    ":id",
    encodeURIComponent(id),
  )}`;
};

export { getDocumentExportApiPath };
