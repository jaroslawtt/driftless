// Why a publication call was refused (ADR-0029). `not-found` on the owner's
// GET means web publishing is off (or the document is gone): the dialog and
// the settings section are not drawn. `forbidden` and `not-found` on a write
// mean the owner's rights are gone. `invalid` is an id or body the schema or
// the backend refuses (413, 422), `rate-limited` a 429, `unreachable` a call
// whose outcome is unknown (the backend was not reached, or the answer was
// lost), `error` anything else.
type DocumentPublicationsFailure =
  | "error"
  | "forbidden"
  | "invalid"
  | "not-found"
  | "rate-limited"
  | "unreachable";

type DocumentPublicationsActionResult<T> =
  | { status: "error"; reason: DocumentPublicationsFailure; message: string }
  | { status: "success"; data: T };

export {
  type DocumentPublicationsActionResult,
  type DocumentPublicationsFailure,
};
