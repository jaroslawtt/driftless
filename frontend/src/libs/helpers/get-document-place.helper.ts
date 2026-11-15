import { type DocumentPlace, type MoveDocumentTarget } from "../types/types";

// Where a document lies now, in the terms the move route takes: what Undo of
// a move puts it back to.
const getDocumentPlace = ({ space }: MoveDocumentTarget): DocumentPlace => {
  return {
    spaceId: space?.id ?? null,
    folderId: space?.folder?.id ?? null,
  };
};

export { getDocumentPlace };
