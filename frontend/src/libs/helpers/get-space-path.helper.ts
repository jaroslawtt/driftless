import { AppRoute } from "../enums/enums";

// The Documents screen on a space or on a folder of it (ADR-0020):
// `/?space=<id>` and `/?space=<id>&folder=<id>`, the place's screen on the
// "All documents" tab, with no filters.
const getSpacePath = (spaceId: string, folderId?: string): string => {
  const search = new URLSearchParams({ space: spaceId });

  if (folderId !== undefined) {
    search.set("folder", folderId);
  }

  return `${AppRoute.ROOT}?${search.toString()}`;
};

export { getSpacePath };
