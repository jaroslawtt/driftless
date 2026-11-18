import { ApiPath, DocumentsApiPath } from "@shared/index";

// The backend path of a set export, GET /documents/export.
const getDocumentsExportApiPath = (): string => {
  return `${ApiPath.DOCUMENTS}${DocumentsApiPath.EXPORT}`;
};

export { getDocumentsExportApiPath };
