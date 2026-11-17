const DOCUMENT_PATH_PATTERN =
  /^\/documents\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/?$/i;

// The id of the document the address names, or null for any other address
// (the offline shell is served for every one). `/documents/new` and a
// malformed id are not documents.
const getOfflineDocumentId = (pathname: string): null | string => {
  const match = DOCUMENT_PATH_PATTERN.exec(pathname);

  return match?.[1]?.toLowerCase() ?? null;
};

export { getOfflineDocumentId };
