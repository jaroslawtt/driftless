// Bodies of the documents API's error answers: `{ message }`.
const DocumentErrorMessage = {
  // A member may not do this with the document: a call to a route only the
  // owner may use (ADR-0008, decision 5).
  FORBIDDEN: "You do not have permission to do this with the document",
  // An archive, unarchive, trash, restore or purge body that is not 1 to
  // BULK_IDS_MAX distinct UUIDs (ADR-0011, decision 5).
  INVALID_IDS: "Invalid document ids",
  // A POST /documents/move body the schema refuses or that is too large
  // (ADR-0020, decision 6).
  INVALID_MOVE: "Invalid move request",
  // Archive or unarchive of a document in Trash (ADR-0011, decision 5).
  IN_TRASH: "Document is in Trash",
  // Delete forever of a document that is not in Trash (ADR-0011,
  // decision 5): it goes to Trash first.
  NOT_IN_TRASH: "Document is not in Trash",
  // A body the schema refuses, or a POST /documents state that is not a
  // valid document (ADR-0010, decision 6).
  INVALID_PAYLOAD: "Invalid document payload",
  // GET /documents/:id/export with a `format` outside the list, a repeated
  // or another key (ADR-0025, decision 7).
  INVALID_EXPORT_QUERY: "Invalid export query",
  // GET /documents with a key of documentListQueryValidationSchema that is
  // invalid or repeated: a `page` or `pageSize` out of range or not a
  // number, an unknown `scope`, `edited` or `sort`, a text filter that is
  // empty, too long or holds a control character, or `deleted-*` without
  // `scope=trashed` (ADR-0012, decision 1).
  INVALID_QUERY: "Invalid list query",
  // The owner changed the role of a user who is not a member.
  MEMBER_NOT_FOUND: "Member not found",
  // One text for a document that does not exist, one that belongs to
  // someone else and one the caller has no access to (ADR-0007, decision 6;
  // ADR-0008, decision 5).
  NOT_FOUND: "Document not found",
  // An unknown or disabled share link token, or a regenerate with no link.
  SHARE_LINK_NOT_FOUND: "Share link not found",
} as const;

export { DocumentErrorMessage };
