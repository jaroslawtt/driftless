// The machine-readable `code` of a 422 on a comment route (ADR-0021,
// decision 5). A separate list from `DocumentCommentErrorCode`: the backend
// answers every value of that one as 409.
const DocumentCommentUnprocessableCode = {
  // A mentioned user cannot read the document now. The answer does not say
  // whether such a user exists.
  INVALID_MENTION: "invalid-mention",
} as const;

export { DocumentCommentUnprocessableCode };
