// How long the Documents screen waits for IndexedDB's list of the user's
// documents with local copies (ADR-0014, decision 9), in milliseconds: the
// editor's cap on its reads. A read that takes longer shows no mark, and
// the next one does not wait for it.
const LOCAL_CHANGES_READ_TIMEOUT = 1500;

export { LOCAL_CHANGES_READ_TIMEOUT };
