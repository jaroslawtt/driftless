import { type DocumentSpaceDto } from "@shared/index";

// Where a document lies, as the move route takes it (ADR-0020, decision 3):
// a space (`null`: in none) and a folder of it (`null`: the space's root).
type DocumentPlace = { spaceId: string | null; folderId: string | null };

// The place a new document is created in (POST /documents' `spaceId` and
// `folderId`): always a space, its root when `folderId` is null.
type NewDocumentPlace = DocumentPlace & { spaceId: string };

// A document as "Move to…" and Undo of a move need it: its id, its title for
// the dialog and where it lies now (`null`: in no space, or not the user's).
type MoveDocumentTarget = {
  id: string;
  title: string;
  space: DocumentSpaceDto | null;
};

export { type DocumentPlace, type MoveDocumentTarget, type NewDocumentPlace };
