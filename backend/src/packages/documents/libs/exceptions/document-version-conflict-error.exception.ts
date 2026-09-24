type Constructor = {
  // The version stored now, for the client to learn how far behind it is.
  currentVersion: number;
};

// An update brought a version other than the stored one: the document was
// saved from somewhere else in between and nothing was written (ADR-0007,
// decision 3). The controller maps it to 409.
class DocumentVersionConflictError extends Error {
  public readonly currentVersion: number;

  public constructor({ currentVersion }: Constructor) {
    super("The document was saved with another version.");
    this.name = "DocumentVersionConflictError";
    this.currentVersion = currentVersion;
  }
}

export { DocumentVersionConflictError };
