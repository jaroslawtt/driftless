import { DocumentVersionRestoreErrorCode } from "@shared/index";
import { z } from "zod";
import { type DocumentVersionsFailure } from "../types/types";
import { type DocumentVersionsActionResult } from "../types/types";
import { getDocumentPath } from "~/libs/helpers/helpers";
import {
  GENERIC_ERROR_MESSAGE,
  type RequestApiOptions,
} from "~/libs/packages/api/api";
import { requestApiWithSession } from "~/libs/packages/session/session";

// The backend's ids are UUIDs; anything else cannot name a document or a
// version.
const idSchema = z.guid();

const FAILURE_BY_STATUS_CODE: Partial<Record<number, DocumentVersionsFailure>> =
  {
    403: "forbidden",
    404: "not-found",
    413: "invalid",
    422: "invalid",
  };

// The restore routes' 409 and 422 carry a machine-readable `code` next to
// the message (ADR-0017, decision 5); it wins over the message.
const FAILURE_BY_CODE: Partial<Record<string, DocumentVersionsFailure>> = {
  [DocumentVersionRestoreErrorCode.DISABLED]: "disabled",
  [DocumentVersionRestoreErrorCode.INACTIVE]: "inactive",
  [DocumentVersionRestoreErrorCode.INCOMPATIBLE]: "incompatible",
  [DocumentVersionRestoreErrorCode.LIMIT]: "limit",
  [DocumentVersionRestoreErrorCode.OPERATION_CONFLICT]: "operation-conflict",
  [DocumentVersionRestoreErrorCode.STALE]: "stale",
};

// A 409 of the history routes carries only the backend's message (the
// service's DocumentVersionError texts), so the reason is read from it.
const getConflictFailure = (message: string): DocumentVersionsFailure => {
  if (message.includes("Protected history limit")) {
    return "limit";
  }

  if (message.includes("reserved")) {
    return "reserved";
  }

  if (message.includes("Unarchive")) {
    return "inactive";
  }

  return "error";
};

type Request<T> = {
  documentId: unknown;
  versionId?: unknown;
  getPath: (documentId: string, versionId: string) => string;
  options: RequestApiOptions;
  // What the answer must be; `null` for a 204.
  response: z.ZodType<T>;
};

/**
 * One call of a history route (ADR-0017) for the server actions around it.
 * The ids are checked before anything is sent and the answer against the
 * shared schema before it is passed on. A 401 redirects to /session-expired
 * with the document's page in `?next=` (inside requestApiWithSession). Any
 * other failure comes back with a reason the panel reacts to and the
 * backend's `{ message }` (or the generic one).
 */
const requestDocumentVersions = async <T>({
  documentId,
  versionId,
  getPath,
  options,
  response,
}: Request<T>): Promise<DocumentVersionsActionResult<T>> => {
  const document = idSchema.safeParse(documentId);
  const version =
    versionId === undefined ? null : idSchema.safeParse(versionId);

  if (!document.success || version?.success === false) {
    return {
      status: "error",
      reason: "invalid",
      message: GENERIC_ERROR_MESSAGE,
    };
  }

  const result = await requestApiWithSession(
    getPath(document.data, version?.data ?? ""),
    options,
    getDocumentPath(document.data),
  );

  if (result.status === "error") {
    const codeFailure =
      result.code === undefined ? undefined : FAILURE_BY_CODE[result.code];
    const reason =
      codeFailure ??
      (result.statusCode === null
        ? "unreachable"
        : result.statusCode === 409
          ? getConflictFailure(result.message)
          : (FAILURE_BY_STATUS_CODE[result.statusCode] ?? "error"));

    return { status: "error", reason, message: result.message };
  }

  const data = response.safeParse(result.data);

  return data.success
    ? { status: "success", data: data.data }
    : { status: "error", reason: "error", message: GENERIC_ERROR_MESSAGE };
};

export { requestDocumentVersions };
