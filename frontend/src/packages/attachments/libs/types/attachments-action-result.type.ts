import { type AttachmentErrorCodeValue } from "@shared/index";

// Why a call of an attachment route was refused (ADR-0022). `unauthorized` is
// the route handlers' own 401 (the session is gone: no redirect, the caller
// goes to /session-expired). `not-found` and `forbidden` mean the caller's
// access to the document is gone or too low (a viewer cannot upload). `refused`
// is a refusal that names a machine-readable `code` (limits, bad image, name,
// storage), which the caller turns into text. `rate-limited` is the 429 of the
// write limiter. `invalid` is a malformed request (400, 411, or 413/422 with no
// code). `unreachable` is a call whose outcome is unknown (the network or the
// bridge did not answer); `error` is anything else.
type AttachmentsFailure =
  | "error"
  | "forbidden"
  | "invalid"
  | "not-found"
  | "rate-limited"
  | "refused"
  | "unauthorized"
  | "unreachable";

type AttachmentsActionResult<T> =
  | {
      status: "error";
      reason: AttachmentsFailure;
      message: string;
      code?: AttachmentErrorCodeValue;
    }
  | { status: "success"; data: T };

export { type AttachmentsActionResult, type AttachmentsFailure };
