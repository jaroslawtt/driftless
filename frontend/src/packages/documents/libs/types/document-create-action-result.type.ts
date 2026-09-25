import { type DocumentSaveFailure } from "./document-save-failure.type";
import { type DocumentSaveResponse } from "./document-save-response.type";

// The create action's answer: the new document, or why it was not created.
type DocumentCreateActionResult =
  | { status: "success"; data: DocumentSaveResponse }
  | DocumentSaveFailure;

export { type DocumentCreateActionResult };
