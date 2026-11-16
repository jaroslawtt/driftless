import { z } from "zod";
import { type AttachmentsActionResult } from "../types/types";
import { getAttachmentFailure, isAttachmentErrorCode } from "./helpers";
import { getDocumentPath } from "~/libs/helpers/helpers";
import {
  GENERIC_ERROR_MESSAGE,
  type RequestApiOptions,
} from "~/libs/packages/api/api";
import { requestApiWithSession } from "~/libs/packages/session/session";

// The backend's ids are UUIDs; anything else cannot name a document or a file.
const idSchema = z.guid();

type Request<T> = {
  documentId: unknown;
  attachmentId?: unknown;
  getPath: (documentId: string, attachmentId: string) => string;
  options: RequestApiOptions;
  // What the answer must be; `null` for a 204.
  response: z.ZodType<T>;
};

/**
 * One small call of an attachment route (list, delete, copy; ADR-0022) for
 * the server actions around it. The ids are checked before anything is sent
 * and the answer against the shared schema before it is passed on. A 401
 * redirects to /session-expired with the document's page in `?next=` (inside
 * requestApiWithSession). Other failures come back with a reason and the
 * backend's `{ message }` (or the generic one). The bytes of a file never go
 * through here: uploads and downloads are route handlers.
 */
const requestAttachments = async <T>({
  documentId,
  attachmentId,
  getPath,
  options,
  response,
}: Request<T>): Promise<AttachmentsActionResult<T>> => {
  const document = idSchema.safeParse(documentId);
  const attachment =
    attachmentId === undefined ? null : idSchema.safeParse(attachmentId);

  if (!document.success || attachment?.success === false) {
    return {
      status: "error",
      reason: "invalid",
      message: GENERIC_ERROR_MESSAGE,
    };
  }

  const result = await requestApiWithSession(
    getPath(document.data, attachment?.data ?? ""),
    options,
    getDocumentPath(document.data),
  );

  if (result.status === "error") {
    return {
      status: "error",
      reason: getAttachmentFailure(result.statusCode, result.code),
      message: result.message,
      ...(isAttachmentErrorCode(result.code) ? { code: result.code } : {}),
    };
  }

  const data = response.safeParse(result.data);

  return data.success
    ? { status: "success", data: data.data }
    : { status: "error", reason: "error", message: GENERIC_ERROR_MESSAGE };
};

export { requestAttachments };
