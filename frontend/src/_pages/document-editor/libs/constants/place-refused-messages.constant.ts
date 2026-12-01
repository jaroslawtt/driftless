import { type DocumentPlaceRefusal } from "~/packages/documents/documents";

// What the editor says, in a toast, when a new document asked for in a space
// was created in no space instead (ADR-0020; documentCreateAction's
// `placeRefused`).
const PLACE_REFUSED_MESSAGES = {
  "space-full": "This space is full, so the document was created in Documents.",
  "place-unavailable":
    "The space or folder is no longer available, so the document was created in Documents.",
} as const satisfies Record<DocumentPlaceRefusal, string>;

export { PLACE_REFUSED_MESSAGES };
