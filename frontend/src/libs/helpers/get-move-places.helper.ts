import { type SpaceDto } from "@shared/index";
import { type DocumentPlace } from "../types/types";

// One choice of the "Move to…" dialog: outside every space, a space's root
// or a folder of a space.
type MovePlace = {
  // A stable string for the radio group: `none`, `space:<id>` or
  // `folder:<spaceId>:<folderId>`.
  value: string;
  label: string;
  // 0 for "No space" and a space, 1 for a folder.
  depth: 0 | 1;
  place: DocumentPlace;
};

const NO_SPACE_VALUE = "none";

const NO_SPACE: MovePlace = {
  value: NO_SPACE_VALUE,
  label: "No space",
  depth: 0,
  place: { spaceId: null, folderId: null },
};

const matches = (name: string, query: string): boolean => {
  return name.toLocaleLowerCase().includes(query);
};

const getPlaceValue = ({ spaceId, folderId }: DocumentPlace): string => {
  if (spaceId === null) {
    return NO_SPACE_VALUE;
  }

  return folderId === null
    ? `space:${spaceId}`
    : `folder:${spaceId}:${folderId}`;
};

// The places the "Move to…" dialog lists for a search text: "No space" and
// then each space followed by its folders, the user's own only (ADR-0020):
// a space the user was invited to is in the list GET /spaces answers, and a
// member may not move documents into it.
// A text keeps the places whose name contains it, case-insensitively; a
// space that does not match but has a matching folder stays, with only the
// matching folders, and a matching space keeps all its folders. "No space"
// is a place of its own, matched by its label.
const getMovePlaces = (
  spaces: readonly SpaceDto[],
  query: string,
): MovePlace[] => {
  const text = query.trim().toLocaleLowerCase();
  const places: MovePlace[] = [];

  if (text === "" || matches(NO_SPACE.label, text)) {
    places.push(NO_SPACE);
  }

  for (const space of spaces) {
    if (space.access !== "owner") {
      continue;
    }

    const isSpaceMatch = text === "" || matches(space.name, text);
    const folders = isSpaceMatch
      ? space.folders
      : space.folders.filter(({ name }) => matches(name, text));

    if (!isSpaceMatch && folders.length === 0) {
      continue;
    }

    places.push({
      value: `space:${space.id}`,
      label: space.name,
      depth: 0,
      place: { spaceId: space.id, folderId: null },
    });

    for (const folder of folders) {
      places.push({
        value: `folder:${space.id}:${folder.id}`,
        label: folder.name,
        depth: 1,
        place: { spaceId: space.id, folderId: folder.id },
      });
    }
  }

  return places;
};

export { getMovePlaces, getPlaceValue, type MovePlace };
