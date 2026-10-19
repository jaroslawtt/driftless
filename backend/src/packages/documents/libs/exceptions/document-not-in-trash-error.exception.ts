// Delete forever of a document that is not in Trash (ADR-0011, decision
// 5): it goes to Trash first. The controller maps it to 409.
class DocumentNotInTrashError extends Error {
  public constructor() {
    super("The document is not in Trash.");
    this.name = "DocumentNotInTrashError";
  }
}

export { DocumentNotInTrashError };
