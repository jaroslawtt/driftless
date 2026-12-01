import { DocumentAccess } from "@shared/index";
import { type DocumentsPlace } from "../types/types";
import { type NewDocumentPlace } from "~/libs/types/types";

// Where "New document" on the screen of a space or folder creates the
// document (ADR-0020): that place, when the user owns the space. A new
// document goes where a move could take it, and a move only takes a document
// into the caller's own space; a space the user was invited to, and the
// screen of no place, create it in no space, as before.
const getNewDocumentPlace = (
  place: DocumentsPlace,
): NewDocumentPlace | null => {
  if (place === null || place.space.access !== DocumentAccess.OWNER) {
    return null;
  }

  return { spaceId: place.space.id, folderId: place.folder?.id ?? null };
};

export { getNewDocumentPlace };
