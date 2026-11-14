class DocumentVersionError extends Error {
  public readonly code:
    | "disabled"
    | "forbidden"
    | "inactive"
    | "incompatible"
    | "invalid-snapshot"
    | "limit"
    | "not-found"
    | "operation-conflict"
    | "reserved"
    | "stale";
  public constructor(code: DocumentVersionError["code"]) {
    const messages = {
      disabled: "Version restoration is not enabled on this server",
      incompatible:
        "This version was written by another editor schema and cannot be restored",
      "operation-conflict":
        "This restore operation id was already used for another request",
      stale:
        "The document changed after it was shown; review the current document again",
      forbidden: "Document history operation is not permitted",
      inactive: "Unarchive the document before changing history",
      "invalid-snapshot": "Document snapshot is invalid or incompatible",
      limit:
        "Protected history limit reached; the owner can delete protected versions",
      "not-found": "Document not found",
      reserved: "Version is reserved by an unfinished restore",
    };
    super(messages[code]);
    this.code = code;
  }
}
export { DocumentVersionError };
