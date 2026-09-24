import { AppRoute } from "~/libs/enums/enums";

// The URL of a new, blank document: AppRoute.NEW_DOCUMENT with a draft id in
// `?draft=`. A link to the bare route clicked on the draft's own page would
// be a navigation to the same URL, and App Router keeps the page's client
// state across it: the draft would not start over. A new id each time makes
// every "New document" a different URL, and the page keys the draft by it.
const getNewDocumentPath = (draftId: string): string => {
  const query = new URLSearchParams({ draft: draftId });

  return `${AppRoute.NEW_DOCUMENT}?${query.toString()}`;
};

export { getNewDocumentPath };
