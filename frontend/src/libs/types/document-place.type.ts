import { type DocumentSpaceDto } from "@shared/index";

// Where a document lies, as the move route takes it (ADR-0020, decision 3):
// a space (`null`: in none) and a folder of it (`null`: the space's root).
type DocumentPlace = { spaceId: string | null; folderId: string | null };

// A document as "Move to…" and Undo of a move need it: its id, its title for
// the dialog and where it lies now (`null`: in no space, or not the user's).
type MoveDocumentTarget = {
  id: string;
  title: string;
  space: DocumentSpaceDto | null;
};

export { type DocumentPlace, type MoveDocumentTarget };
