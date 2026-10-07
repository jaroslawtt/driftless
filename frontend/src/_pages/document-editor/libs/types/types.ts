import {
  type BLOCK_TYPES,
  type DOCUMENT_INSERT_ITEMS,
  type DOCUMENT_TEMPLATES,
} from "../constants/constants";

// One entry of the editor sidebar's "Recent" list: a document from
// GET /documents, its page, and when it was last edited ("5 minutes ago").
type EditorRecentDocument = {
  id: string;
  href: string;
  title: string;
  editedLabel: string;
};
// Read off the static data, so the data stays the one place to edit.
type BlockType = (typeof BLOCK_TYPES)[number]["value"];
type DocumentTemplate = (typeof DOCUMENT_TEMPLATES)[number];
// One entry of the "/" and Insert menus.
type DocumentInsertItem = (typeof DOCUMENT_INSERT_ITEMS)[number];

// Where the autosave stands. idle: nothing edited since the page opened;
// pending: edits wait for the pause; saving: a request is in flight; saved;
// error: the last save failed and may pass on the next try; too-large
// (413) and invalid (422): the backend refused the document as it is, so
// the same save fails again until the text changes; conflict: someone else
// — another person with edit access, or this user in another tab — saved
// first, and saving has stopped (ADR-0007, decision 3; ADR-0008);
// forbidden: the backend no longer lets this user save the document (403:
// the owner made them a viewer; 404: the owner removed them or deleted the
// document), and saving has stopped too.
type AutosaveStatus =
  | "conflict"
  | "error"
  | "forbidden"
  | "idle"
  | "invalid"
  | "pending"
  | "saved"
  | "saving"
  | "too-large";

// A document the backend has: its id and the version the next save starts
// from.
type StoredDocument = {
  id: string;
  version: number;
};

// How one save ended.
type AutosaveOutcome = Extract<
  AutosaveStatus,
  "conflict" | "error" | "forbidden" | "invalid" | "saved" | "too-large"
>;

// Why a collaborative document stopped syncing for good (ADR-0010,
// decisions 8 and 9): a close code the server ends the connection with, the
// editor's content check (contentError), a ticket refused with 404, or a
// room rebuilt from the stored JSON while this tab was away
// (reloaded-elsewhere: sending this tab's Y.Doc to it would double the
// text), or a role change the page did not redraw for (access-changed). Each has its message and Reload; none reconnects by itself.
type CollaborationFinalStatus =
  | "access-changed"
  | "access-revoked"
  | "cannot-open"
  | "closed"
  | "content-error"
  | "deleted"
  | "invalid-change"
  | "protocol-conflict"
  | "rate-limited"
  | "reloaded-elsewhere"
  | "schema-mismatch"
  | "too-large"
  | "unavailable";

// Where a collaborative document's connection stands (ADR-0010, decision
// 11). connecting: not synced with the room yet since the page opened;
// saving: synced, with changes of this tab the server has not acknowledged;
// saved: synced, everything acknowledged; offline: the connection dropped,
// or the first one has not come up for a while, and attempts go on.
type CollaborationStatus =
  | "connecting"
  | "offline"
  | "saved"
  | "saving"
  | CollaborationFinalStatus;

// What the page reads off the connection.
type CollaborationConnectionState = {
  status: CollaborationStatus;
  // The first sync with the room is done: the editor may mount on the
  // Y.Doc (ADR-0010, decision 7). Stays true after a drop.
  isSynced: boolean;
  // The Y.Doc holds changes of this tab the server has not acknowledged:
  // closing the tab would lose them (beforeunload).
  hasUnconfirmedChanges: boolean;
  // The document changed after the first sync, here or elsewhere.
  hasChanged: boolean;
};

export {
  type AutosaveOutcome,
  type AutosaveStatus,
  type CollaborationConnectionState,
  type CollaborationFinalStatus,
  type CollaborationStatus,
  type BlockType,
  type DocumentInsertItem,
  type DocumentTemplate,
  type EditorRecentDocument,
  type StoredDocument,
};
