import {
  type BLOCK_TYPES,
  type EDITOR_DOCUMENTS,
  type EDITOR_RECENT_DOCUMENTS,
} from "../constants/constants";

// Read off the static data, so the data stays the one place to edit until
// documents come from the backend.
type EditorDocument = (typeof EDITOR_DOCUMENTS)[number];
type EditorRecentDocument = (typeof EDITOR_RECENT_DOCUMENTS)[number];
type BlockType = (typeof BLOCK_TYPES)[number]["value"];

export { type BlockType, type EditorDocument, type EditorRecentDocument };
