// The document is in Trash, and this change does not apply there: archive
// or unarchive (ADR-0011, decision 5). The controller maps it to 409.
class DocumentInTrashError extends Error {
  public constructor() {
    super("The document is in Trash.");
    this.name = "DocumentInTrashError";
  }
}

export { DocumentInTrashError };
