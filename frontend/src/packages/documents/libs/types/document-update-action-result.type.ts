import { type DocumentSaveResponse } from "./document-save-response.type";
import { type ActionResult } from "~/libs/types/types";

// The update action's answer: a save, an error, or the version conflict of
// ADR-0007 (decision 3): the backend holds a newer version, which the
// editor must not overwrite.
type DocumentUpdateActionResult =
  | ActionResult<DocumentSaveResponse>
  | { status: "conflict" };

export { type DocumentUpdateActionResult };
