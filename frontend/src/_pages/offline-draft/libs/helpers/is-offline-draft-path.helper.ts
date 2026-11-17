// Whether the address is the new document's page, which the offline shell
// serves for `/documents/new` (any `?draft=`; the query is not part of the
// pathname).
const isOfflineDraftPath = (pathname: string): boolean => {
  return pathname === "/documents/new" || pathname === "/documents/new/";
};

export { isOfflineDraftPath };
