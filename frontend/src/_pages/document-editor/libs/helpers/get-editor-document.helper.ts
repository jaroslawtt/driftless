import { EDITOR_DOCUMENTS } from "../constants/constants";
import { type EditorDocument } from "../types/types";

// The document with this id, or null when there is none (the page answers
// with a 404).
const getEditorDocument = (id: string): EditorDocument | null => {
  return EDITOR_DOCUMENTS.find((document) => document.id === id) ?? null;
};

export { getEditorDocument };
