// The IndexedDB database of local copies (ADR-0014, decision 2 and its
// «Уточнение 2026-10-27»): a small head per record in COPIES_STORE, its Yjs
// updates one entry each in UPDATES_STORE, and META_STORE, which holds the
// last signed-in user under LAST_USER_KEY (decision 7), so the error page
// can name whose copies Sign out deletes. Other tabs of the app hear on
// CHANNEL_NAME which records a page has taken over or deleted, and which
// user signed out.
const LocalCopyDatabase = {
  NAME: "driftless-local-copies",
  VERSION: 1,
  COPIES_STORE: "copies",
  UPDATES_STORE: "updates",
  META_STORE: "meta",
  LAST_USER_KEY: "lastUser",
  USER_INDEX: "userId",
  DOCUMENT_INDEX: "userId_documentKey",
  CHANNEL_NAME: "driftless-local-copies",
} as const;

export { LocalCopyDatabase };
