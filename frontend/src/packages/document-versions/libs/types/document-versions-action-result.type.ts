// Why a history call was refused (ADR-0017). `not-found` and `forbidden`
// mean the caller's access to the document is gone or lower than the call
// needs: the panel drops everything it loaded. `limit`, `reserved` and
// `inactive` are the 409s of a checkpoint or a deletion: the protected
// budget is full, an unfinished restore holds the version, the document is
// archived. `invalid` is a body or id the schema or the backend refuses
// (413, 422), `error` anything else, the backend down included.
type DocumentVersionsFailure =
  | "error"
  | "forbidden"
  | "inactive"
  | "invalid"
  | "limit"
  | "not-found"
  | "reserved";

type DocumentVersionsActionResult<T> =
  | { status: "error"; reason: DocumentVersionsFailure; message: string }
  | { status: "success"; data: T };

export { type DocumentVersionsActionResult, type DocumentVersionsFailure };
