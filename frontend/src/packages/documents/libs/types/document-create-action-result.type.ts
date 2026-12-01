import { type DocumentSaveFailure } from "./document-save-failure.type";
import { type DocumentSaveResponse } from "./document-save-response.type";

// Why the place of a create was refused, so the document was created in no
// space instead (ADR-0020): the space is full (409 `document-limit`), or the
// space or folder is no longer the user's (404).
type DocumentPlaceRefusal = "place-unavailable" | "space-full";

// The create action's answer: the new document, or why it was not created.
type DocumentCreateActionResult =
  // `created`: this request made the document (201); false when the
  // draft's key already had one (200), which the backend answers with that
  // document (ticket collaboration-debt/02). `placeRefused`: the document
  // was asked for in a space and created in none; the editor says so.
  | {
      status: "success";
      data: DocumentSaveResponse;
      created: boolean;
      placeRefused?: DocumentPlaceRefusal;
    }
  // The session cookie is another user's than the page's: nothing was
  // created.
  | { status: "session-changed" }
  // The session's user could not be read (GET /auth/me failed or answered
  // off the schema), so POST /documents was not sent: the page may retry,
  // and nothing can have been created by this request.
  | { status: "not-sent" }
  | DocumentSaveFailure;

export { type DocumentCreateActionResult, type DocumentPlaceRefusal };
