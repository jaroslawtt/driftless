// The process runs as many set exports as it allows: 503 `export-busy` with
// a constant `Retry-After`.
class DocumentExportBusyError extends Error {
  public constructor() {
    super("The server is busy with other exports.");
    this.name = "DocumentExportBusyError";
  }
}

export { DocumentExportBusyError };
