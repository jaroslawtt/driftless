// Why a history call was refused (ADR-0017). `not-found` and `forbidden`
// mean the caller's access to the document is gone or lower than the call
// needs: the panel drops everything it loaded. `limit`, `reserved` and
// `inactive` are the 409s of a checkpoint or a deletion: the protected
// budget is full, an unfinished restore holds the version, the document is
// archived. `invalid` is a body or id the schema or the backend refuses
// (413, 422), `error` anything else, the backend down included.
// The restore routes add the codes the server names (ADR-0017, decision 5):
// `disabled` (strict mode is off), `incompatible` (the version's schema is
// not this editor's), `stale` (the confirmation no longer matches the
// document: a newer change, another generation or room, an expired token),
// `operation-conflict` (the operation id was used with another version or
// token). `unreachable` is a call whose outcome is unknown (the backend was
// not reached, or the answer was lost): a retry keeps its operation id.
type DocumentVersionsFailure =
  | "disabled"
  | "error"
  | "forbidden"
  | "inactive"
  | "incompatible"
  | "invalid"
  | "limit"
  | "not-found"
  | "operation-conflict"
  | "reserved"
  | "stale"
  | "unreachable";

type DocumentVersionsActionResult<T> =
  | { status: "error"; reason: DocumentVersionsFailure; message: string }
  | { status: "success"; data: T };

export { type DocumentVersionsActionResult, type DocumentVersionsFailure };
