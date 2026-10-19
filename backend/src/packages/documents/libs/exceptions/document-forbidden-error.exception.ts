// The caller has access to the document but not for this: a viewer's save,
// or a member calling a route only the owner may use (ADR-0008, decision 5;
// archive, unarchive, trash and restore, ADR-0011, decision 5).
// The controller maps it to 403. A caller with no access at all gets
// DocumentNotFoundError instead, so the document is not revealed.
class DocumentForbiddenError extends Error {
  public constructor() {
    super("The caller's access to the document does not allow this.");
    this.name = "DocumentForbiddenError";
  }
}

export { DocumentForbiddenError };
