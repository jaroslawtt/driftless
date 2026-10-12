// Bodies of the documents API's error answers: `{ message }`.
const DocumentErrorMessage = {
  // A member may not do this with the document: a call to a route only the
  // owner may use (ADR-0008, decision 5).
  FORBIDDEN: "You do not have permission to do this with the document",
  // A body the schema refuses, or a POST /documents state that is not a
  // valid document (ADR-0010, decision 6).
  INVALID_PAYLOAD: "Invalid document payload",
  // GET /documents with a `page` or `pageSize` out of range or not a number,
  // or a `scope` other than owned and shared.
  INVALID_QUERY: "Invalid page or page size",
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
