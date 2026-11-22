import {
  ApiPath,
  type DocumentsApiPath,
  documentBulkValidationSchema,
  documentTrashResponseValidationSchema,
} from "@shared/index";
import {
  type DocumentLifecycleActionResult,
  type DocumentLifecycleFailure,
} from "../types/types";
import { GENERIC_ERROR_MESSAGE } from "~/libs/packages/api/api";
import { requestApiWithSession } from "~/libs/packages/session/session";

type LifecyclePath = (typeof DocumentsApiPath)[
  | "ARCHIVE"
  | "PURGE"
  | "RESTORE"
  | "TRASH"
  | "UNARCHIVE"];

const FAILURE_BY_STATUS_CODE: Partial<
  Record<number, DocumentLifecycleFailure>
> = {
  403: "forbidden",
  404: "not-found",
  409: "conflict",
  413: "invalid",
  422: "invalid",
};

/**
 * One call of an archive or Trash route (ADR-0011, decision 5) for the
 * server actions around it: POST /documents/<path> { ids }, 204. The ids
 * come from the browser and are checked against the shared schema (1 to
 * BULK_IDS_MAX distinct UUIDs) before anything is sent; a refused list is
 * `invalid` with no request. `next` is the page the call comes from: a 401
 * redirects to /session-expired with it (inside requestApiWithSession,
 * whose getPathWithNext drops anything but a safe local path).
 */
const requestDocumentLifecycle = async ({
  path,
  ids,
  next,
}: {
  path: LifecyclePath;
  ids: unknown;
  next: unknown;
}): Promise<DocumentLifecycleActionResult> => {
  const body = documentBulkValidationSchema.safeParse({ ids });

  if (!body.success) {
    return {
      status: "error",
      reason: "invalid",
      message: GENERIC_ERROR_MESSAGE,
    };
  }

  const result = await requestApiWithSession(
    `${ApiPath.DOCUMENTS}${path}`,
    { method: "POST", body: body.data },
    typeof next === "string" ? next : undefined,
  );

  if (result.status === "success") {
    if (path !== "/trash") {
      return { status: "success" };
    }

    // The Trash route names the publications it took away (ADR-0029,
    // decision 9). The move itself succeeded, so a body that cannot be read
    // is no failure: nothing is reported as unpublished.
    const trashed = documentTrashResponseValidationSchema.safeParse(
      result.data,
    );

    return {
      status: "success",
      unpublishedIds: trashed.success ? trashed.data.unpublishedIds : [],
    };
  }

  return {
    status: "error",
    reason:
      (result.statusCode === null
        ? undefined
        : FAILURE_BY_STATUS_CODE[result.statusCode]) ?? "error",
    message: result.message,
  };
};

export { requestDocumentLifecycle };
