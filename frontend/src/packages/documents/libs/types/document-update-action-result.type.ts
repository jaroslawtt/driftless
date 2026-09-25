import { type DocumentSaveFailure } from "./document-save-failure.type";
import { type DocumentSaveResponse } from "./document-save-response.type";

// The update action's answer: a save, a failure, or the version conflict of
// ADR-0007 (decision 3): the backend holds a newer version, which the
// editor must not overwrite.
type DocumentUpdateActionResult =
  | { status: "conflict" }
  | { status: "success"; data: DocumentSaveResponse }
  | DocumentSaveFailure;

export { type DocumentUpdateActionResult };
