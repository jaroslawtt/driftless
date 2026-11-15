import { type SpaceDto } from "@shared/index";
import { type DocumentsPlace, type DocumentsQuery } from "../types/types";

type Result = {
  place: DocumentsPlace;
  // The query with a space or folder the user does not have taken out.
  query: DocumentsQuery;
  // The URL named a space or folder that is not among the user's own (deleted,
  // someone else's, a folder of another space): the screen redirects to the
  // same list without it instead of showing the backend's 404.
  isStale: boolean;
};

// Finds the space and the folder of `?space=&folder=` among the user's own
// spaces (ADR-0020, decision 3). The backend answers 404 for a place the
// caller does not own, and a bookmark outlives a deleted space, so the page
// looks first: a space that is not there drops both keys, a folder that is
// not in that space drops it.
const getDocumentsPlace = (
  query: DocumentsQuery,
  spaces: readonly SpaceDto[],
): Result => {
  const { space: spaceId, folder: folderId, ...rest } = query;

  if (spaceId === undefined) {
    return { place: null, query, isStale: false };
  }

  const space = spaces.find(({ id }) => id === spaceId);

  if (space === undefined) {
    return { place: null, query: rest, isStale: true };
  }

  if (folderId === undefined) {
    return { place: { space, folder: null }, query, isStale: false };
  }

  const folder = space.folders.find(({ id }) => id === folderId);

  if (folder === undefined) {
    return {
      place: { space, folder: null },
      query: { ...rest, space: spaceId },
      isStale: true,
    };
  }

  return { place: { space, folder }, query, isStale: false };
};

export { getDocumentsPlace };
