// The document is in Trash and its owner asked to export it alone: only the
// whole account export takes Trash (ADR-0025, decision 9). The controller
// maps it to 409 with a `code`; a member gets a 404 before this.
class DocumentExportInTrashError extends Error {
  public constructor() {
    super("The document is in Trash.");
    this.name = "DocumentExportInTrashError";
  }
}

export { DocumentExportInTrashError };
