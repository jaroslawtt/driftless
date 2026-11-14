class DocumentVersionError extends Error {
  public readonly code:
    | "forbidden"
    | "inactive"
    | "invalid-snapshot"
    | "limit"
    | "not-found"
    | "reserved";
  public constructor(code: DocumentVersionError["code"]) {
    const messages = {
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
