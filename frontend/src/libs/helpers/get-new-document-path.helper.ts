import { type NewDocumentPlace } from "../types/types";
import { AppRoute } from "~/libs/enums/enums";

// The URL of a new, blank document: AppRoute.NEW_DOCUMENT with a draft id in
// `?draft=`. A link to the bare route clicked on the draft's own page would
// be a navigation to the same URL, and App Router keeps the page's client
// state across it: the draft would not start over. A new id each time makes
// every "New document" a different URL, and the page keys the draft by it.
//
// `place`: the space (and folder) the document is created in (ADR-0020), as
// `&space=` and `&folder=` after the draft id, so a reload of the draft
// keeps it; the page hands it to the create.
const getNewDocumentPath = (
  draftId: string,
  place: NewDocumentPlace | null = null,
): string => {
  const query = new URLSearchParams({ draft: draftId });

  if (place !== null) {
    query.set("space", place.spaceId);

    if (place.folderId !== null) {
      query.set("folder", place.folderId);
    }
  }

  return `${AppRoute.NEW_DOCUMENT}?${query.toString()}`;
};

export { getNewDocumentPath };
