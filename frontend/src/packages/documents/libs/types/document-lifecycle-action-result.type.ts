// Why an archive, unarchive, trash, restore or purge was refused
// (ADR-0011, decision 5): ids the schema refuses or a body the backend
// refuses (invalid), a document the caller cannot reach (not-found), a
// member's call to an owner's route (forbidden), a document in the wrong
// state — archive of one in Trash, Delete forever of one that is not
// (conflict) — and anything else, the backend down included (error).
type DocumentLifecycleFailure =
  | "conflict"
  | "error"
  | "forbidden"
  | "invalid"
  | "not-found";

// The answer of the archive and Trash actions: the backend's 204 (Trash:
// 200 with `unpublishedIds`, the documents whose web publication the move
// took away), or why not with the message to show (the backend's own, else
// the generic one).
type DocumentLifecycleActionResult =
  | { status: "error"; reason: DocumentLifecycleFailure; message: string }
  | { status: "success"; unpublishedIds?: string[] };

export { type DocumentLifecycleActionResult, type DocumentLifecycleFailure };
