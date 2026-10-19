// The archive and Trash actions of the Documents screen (ADR-0011,
// decision 9), each with the name a row's menu and the selection bar show.
const DOCUMENT_ACTION_LABELS = {
  archive: "Archive",
  unarchive: "Unarchive",
  trash: "Move to Trash",
  restore: "Restore",
  purge: "Delete forever",
} as const;

export { DOCUMENT_ACTION_LABELS };
