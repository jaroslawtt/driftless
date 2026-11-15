import { type SpaceDto } from "@shared/index";
import { type DocumentPlace } from "../types/types";
import { type SpacesFailure } from "~/packages/spaces/spaces";

// The refusals of a move that mean the page is out of date: a place or a
// document that is gone, someone else's document, one in Trash. The screen
// reads the list and the sidebar's places again after them. The other
// refusals (a limit) show the backend's own message.
const MOVE_STALE_MESSAGES = {
  "not-found":
    "That place or some of the documents no longer exist. Nothing was moved.",
  forbidden:
    "Only the owner can move some of the selected documents. Nothing was moved.",
  "document-in-trash":
    "Some of the selected documents are in Trash. Nothing was moved.",
} as const satisfies Partial<Record<SpacesFailure, string>>;

const isStaleMoveFailure = (
  reason: SpacesFailure,
): reason is keyof typeof MOVE_STALE_MESSAGES => {
  return reason in MOVE_STALE_MESSAGES;
};

// "Plans" or "Plans / Q4": how the toast names the place a move went to;
// `null` for "No space" or a place the list no longer has.
const getPlaceLabel = (
  spaces: readonly SpaceDto[],
  { spaceId, folderId }: DocumentPlace,
): string | null => {
  const space = spaces.find(({ id }) => id === spaceId);

  if (space === undefined) {
    return null;
  }

  const folder = space.folders.find(({ id }) => id === folderId);

  return folder === undefined ? space.name : `${space.name} / ${folder.name}`;
};

// What the toast of a successful move says: "Document moved to “Plans / Q4”",
// "3 documents moved to “Plans”", "Document taken out of its space".
const getMoveMessage = (
  spaces: readonly SpaceDto[],
  count: number,
  target: DocumentPlace,
): string => {
  const label = getPlaceLabel(spaces, target);
  const subject = count === 1 ? "Document" : `${count} documents`;

  if (label === null) {
    return count === 1
      ? "Document taken out of its space"
      : `${subject} taken out of their spaces`;
  }

  return `${subject} moved to “${label}”`;
};

export { getMoveMessage, isStaleMoveFailure, MOVE_STALE_MESSAGES };
