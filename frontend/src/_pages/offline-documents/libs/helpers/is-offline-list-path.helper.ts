// Whether the address is the Documents screen: `/`, whatever its query (the
// offline shell is served for every address, ADR-0023, decision 1). The
// query is not part of `pathname`.
const isOfflineListPath = (pathname: string): boolean => {
  return pathname === "/";
};

export { isOfflineListPath };
