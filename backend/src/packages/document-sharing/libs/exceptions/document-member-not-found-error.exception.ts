// The owner named a user who is not a member of the document. The
// controller maps it to 404.
class DocumentMemberNotFoundError extends Error {
  public constructor() {
    super("Document member not found.");
    this.name = "DocumentMemberNotFoundError";
  }
}

export { DocumentMemberNotFoundError };
