import { type DocumentSaveFailure } from "./document-save-failure.type";
import { type DocumentSaveResponse } from "./document-save-response.type";

// The create action's answer: the new document, or why it was not created.
type DocumentCreateActionResult =
  // `created`: this request made the document (201); false when the
  // draft's key already had one (200), which the backend answers with that
  // document (ticket collaboration-debt/02).
  | { status: "success"; data: DocumentSaveResponse; created: boolean }
  // The session cookie is another user's than the page's: nothing was
  // created.
  | { status: "session-changed" }
  | DocumentSaveFailure;

export { type DocumentCreateActionResult };
