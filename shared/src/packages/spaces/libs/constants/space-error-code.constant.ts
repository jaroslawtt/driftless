// The machine-readable `code` of a 409 on a space route or on
// POST /documents/move (ADR-0020, decision 6).
const SpaceErrorCode = {
  // The owner already has SpaceRule.SPACES_MAX spaces.
  SPACE_LIMIT: "space-limit",
  // The space already has SpaceRule.FOLDERS_MAX folders.
  FOLDER_LIMIT: "folder-limit",
  // A join or return past the member limit (ticket 03).
  MEMBER_LIMIT: "member-limit",
  // A move that would take the space past SpaceRule.DOCUMENTS_MAX.
  DOCUMENT_LIMIT: "document-limit",
  // Deleting a space that still holds a document in any state.
  SPACE_NOT_EMPTY: "space-not-empty",
  // Moving a document that is in Trash.
  DOCUMENT_IN_TRASH: "document-in-trash",
} as const;

export { SpaceErrorCode };
