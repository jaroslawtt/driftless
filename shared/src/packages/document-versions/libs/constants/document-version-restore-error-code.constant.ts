// The machine-readable `code` of a refused restore request (ADR-0017,
// decision 5); the HTTP status says the class, the code says what to do.
const DocumentVersionRestoreErrorCode = {
  // The server has not enabled restoration (ADR-0017, decision 6).
  DISABLED: "restore-disabled",
  // The document is archived: unarchive it first.
  INACTIVE: "document-inactive",
  // The selected version is of another schema version or fails validation.
  INCOMPATIBLE: "version-incompatible",
  // A protected-history count or size budget has no room for the safeguard.
  LIMIT: "history-limit",
  // The operation id was used with another version or token.
  OPERATION_CONFLICT: "operation-conflict",
  // The document changed after the preparation: look at it again.
  STALE: "restore-stale",
} as const;
export { DocumentVersionRestoreErrorCode };
