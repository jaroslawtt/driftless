// The IndexedDB database of local copies (ADR-0014, decision 2 and its
// «Уточнение 2026-10-27»): a small head per record in COPIES_STORE, its Yjs
// updates one entry each in UPDATES_STORE, and META_STORE, written by Sign
// out's ticket (offline-resilience/04): the last signed-in user, so the
// error page can name whose copies it deletes. Other tabs of the app hear
// on CHANNEL_NAME which records a page has taken over or deleted.
const LocalCopyDatabase = {
  NAME: "driftless-local-copies",
  VERSION: 1,
  COPIES_STORE: "copies",
  UPDATES_STORE: "updates",
  META_STORE: "meta",
  USER_INDEX: "userId",
  DOCUMENT_INDEX: "userId_documentKey",
  CHANNEL_NAME: "driftless-local-copies",
} as const;

export { LocalCopyDatabase };
