import {
  type BLOCK_TYPES,
  type DOCUMENT_TEMPLATES,
  type EDITOR_RECENT_DOCUMENTS,
} from "../constants/constants";

// Read off the static data, so the data stays the one place to edit.
type EditorRecentDocument = (typeof EDITOR_RECENT_DOCUMENTS)[number];
type BlockType = (typeof BLOCK_TYPES)[number]["value"];
type DocumentTemplate = (typeof DOCUMENT_TEMPLATES)[number];

// Where the autosave stands. idle: nothing edited since the page opened;
// pending: edits wait for the pause; saving: a request is in flight; saved;
// error: the last save failed; conflict: another tab saved first, and
// saving has stopped (ADR-0007, decision 3).
type AutosaveStatus =
  | "conflict"
  | "error"
  | "idle"
  | "pending"
  | "saved"
  | "saving";

// A document the backend has: its id and the version the next save starts
// from.
type StoredDocument = {
  id: string;
  version: number;
};

// How one save ended.
type AutosaveOutcome = Extract<AutosaveStatus, "conflict" | "error" | "saved">;

export {
  type AutosaveOutcome,
  type AutosaveStatus,
  type BlockType,
  type DocumentTemplate,
  type EditorRecentDocument,
  type StoredDocument,
};
