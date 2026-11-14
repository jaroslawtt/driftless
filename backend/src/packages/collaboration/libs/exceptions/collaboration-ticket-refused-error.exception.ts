// Why a ticket was not issued, beyond "no access" (ADR-0017, decision 6):
// the client does not speak the generation-aware protocol the server runs
// in strict mode, or its Y.Doc belongs to a generation the document has
// left.
class CollaborationTicketRefusedError extends Error {
  public readonly code: "client-update-required" | "generation-changed";

  public constructor(code: CollaborationTicketRefusedError["code"]) {
    super(
      code === "client-update-required"
        ? "This client must be updated before it can edit documents"
        : "The document was restored since this page was opened",
    );
    this.code = code;
  }
}

export { CollaborationTicketRefusedError };
