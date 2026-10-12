// The state of POST /documents is not a document the backend stores: it
// does not decode as a Yjs update, or its content fails the check a room
// applies to a change (ADR-0010, decisions 6 and 8). The controller maps it
// to 422.
class DocumentStateInvalidError extends Error {
  public constructor() {
    super("The document state is not a valid document.");
    this.name = "DocumentStateInvalidError";
  }
}

export { DocumentStateInvalidError };
