// Why a space, folder or move call was refused (ADR-0020, decision 6).
// `not-found` is a space, folder or document the caller does not own or that
// is gone (404); `forbidden` a document the caller is only a member of (403);
// the 409 codes of the server each have a reason of their own (`space-limit`,
// `folder-limit`, `document-limit`, `space-not-empty`, `document-in-trash`);
// `member-limit` a join past the space's member limit;
// `invalid` a body or id the schema or the backend refuses (413, 422);
// `error` anything else; `unreachable` a call that never reached the backend,
// whose outcome is unknown.
type SpacesFailure =
  | "document-in-trash"
  | "document-limit"
  | "error"
  | "folder-limit"
  | "forbidden"
  | "invalid"
  | "member-limit"
  | "not-found"
  | "space-limit"
  | "space-not-empty"
  | "unreachable";

type SpacesActionResult<T> =
  | { status: "error"; reason: SpacesFailure; message: string }
  | { status: "success"; data: T };

export { type SpacesActionResult, type SpacesFailure };
