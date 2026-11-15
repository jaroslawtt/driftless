import { ApiPath, type DocumentVersionsApiPath } from "@shared/index";

type VersionsPath =
  | typeof DocumentVersionsApiPath.$VERSION_ID
  | typeof DocumentVersionsApiPath.$VERSION_ID_RESTORE
  | typeof DocumentVersionsApiPath.RESTORE_PREPARATION
  | typeof DocumentVersionsApiPath.ROOT;

// The backend path of a history route with the document's id and, for a
// version route, the version's id filled in. Both come from the browser, so
// both are encoded: each stays one path segment.
const getDocumentVersionsApiPath = (
  path: VersionsPath,
  documentId: string,
  versionId = "",
): string => {
  return `${ApiPath.DOCUMENTS}${path
    .replace(":id", encodeURIComponent(documentId))
    .replace(":versionId", encodeURIComponent(versionId))}`;
};

export { getDocumentVersionsApiPath };
