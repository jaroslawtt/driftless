// No document with this id belongs to the caller: it does not exist or it is
// someone else's. The two are one error on purpose, so no layer above can
// tell them apart (ADR-0007, decision 6). The controller maps it to 404.
class DocumentNotFoundError extends Error {
  public constructor() {
    super("Document not found.");
    this.name = "DocumentNotFoundError";
  }
}

export { DocumentNotFoundError };
