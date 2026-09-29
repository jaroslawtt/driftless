import { type DocumentSaveFailure } from "./document-save-failure.type";
import { type DocumentSaveResponse } from "./document-save-response.type";

// The update action's answer: a save, a failure, the version conflict of
// ADR-0007 (decision 3) — the backend holds a newer version, which the
// editor must not overwrite — or forbidden: the user may no longer save
// this document at all (403: the owner made them a viewer; 404: removed
// them or deleted it; ADR-0008).
type DocumentUpdateActionResult =
  | { status: "conflict" }
  | { status: "forbidden" }
  | { status: "success"; data: DocumentSaveResponse }
  | DocumentSaveFailure;

export { type DocumentUpdateActionResult };
