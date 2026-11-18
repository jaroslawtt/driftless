type AttachmentStorageErrorKind =
  | "invalid-key"
  | "not-found"
  | "too-large"
  | "unavailable";

// A refusal of the storage itself: no path, no name, no cause text, so it
// is safe to log.
class AttachmentStorageError extends Error {
  public readonly kind: AttachmentStorageErrorKind;

  public constructor(kind: AttachmentStorageErrorKind) {
    super(`Attachment storage: ${kind}`);
    this.name = "AttachmentStorageError";
    this.kind = kind;
  }
}

export { AttachmentStorageError };
