// A set export was asked on a Bun older than EXPORT_MIN_BUN_VERSION
// (ADR-0025, decision 6). The controller maps it to 503 with a `code`.
class DocumentExportUnavailableError extends Error {
  public constructor() {
    super("Set export needs Bun 1.4.0 or newer.");
    this.name = "DocumentExportUnavailableError";
  }
}

export { DocumentExportUnavailableError };
