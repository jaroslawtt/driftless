// The user already has a set export running: 409 `export-in-progress`.
class DocumentExportInProgressError extends Error {
  public constructor() {
    super("An export is already running.");
    this.name = "DocumentExportInProgressError";
  }
}

export { DocumentExportInProgressError };
