import {
  DocumentCommentErrorCode,
  DocumentCommentUnprocessableCode,
} from "@shared/index";
import { z } from "zod";
import {
  type DocumentCommentsActionResult,
  type DocumentCommentsFailure,
} from "../types/types";
import { getDocumentPath } from "~/libs/helpers/helpers";
import {
  GENERIC_ERROR_MESSAGE,
  type RequestApiOptions,
} from "~/libs/packages/api/api";
import { requestApiWithSession } from "~/libs/packages/session/session";

// The backend's ids are UUIDs; anything else cannot name a document, a
// thread or a comment.
const idSchema = z.guid();

const FAILURE_BY_STATUS_CODE: Partial<Record<number, DocumentCommentsFailure>> =
  {
    403: "forbidden",
    404: "not-found",
    413: "invalid",
    422: "invalid",
    429: "rate-limited",
  };

// A 409 carries the machine-readable `code` of ADR-0019, "API"; a 422 the
// one of ADR-0021, decision 5.
const FAILURE_BY_CODE: Partial<Record<string, DocumentCommentsFailure>> = {
  [DocumentCommentErrorCode.COMMENT_LIMIT]: "comment-limit",
  [DocumentCommentErrorCode.GENERATION_CHANGED]: "generation-changed",
  [DocumentCommentUnprocessableCode.INVALID_MENTION]: "invalid-mention",
  [DocumentCommentErrorCode.OPERATION_CONFLICT]: "operation-conflict",
  [DocumentCommentErrorCode.THREAD_LIMIT]: "thread-limit",
  [DocumentCommentErrorCode.THREAD_RESOLVED]: "thread-resolved",
  [DocumentCommentErrorCode.TOTAL_LIMIT]: "total-limit",
};

type Request<T> = {
  documentId: unknown;
  threadId?: unknown;
  commentId?: unknown;
  getPath: (
    documentId: string,
    ids: { threadId: string; commentId: string },
  ) => string;
  options: RequestApiOptions;
  // What the answer must be; `z.null()` for a 204.
  response: z.ZodType<T>;
};

/**
 * One call of a comment route (ADR-0019) for the server actions around it.
 * The ids are checked before anything is sent and the answer against the
 * shared schema before it is passed on. A 401 redirects to /session-expired
 * with the document's page in `?next=` (inside requestApiWithSession). Any
 * other failure comes back with a reason the panel reacts to and the
 * backend's `{ message }` (or the generic one).
 */
const requestDocumentComments = async <T>({
  documentId,
  threadId,
  commentId,
  getPath,
  options,
  response,
}: Request<T>): Promise<DocumentCommentsActionResult<T>> => {
  const document = idSchema.safeParse(documentId);
  const thread = threadId === undefined ? null : idSchema.safeParse(threadId);
  const comment =
    commentId === undefined ? null : idSchema.safeParse(commentId);

  if (
    !document.success ||
    thread?.success === false ||
    comment?.success === false
  ) {
    return {
      status: "error",
      reason: "invalid",
      message: GENERIC_ERROR_MESSAGE,
    };
  }

  const result = await requestApiWithSession(
    getPath(document.data, {
      threadId: thread?.data ?? "",
      commentId: comment?.data ?? "",
    }),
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
        : (FAILURE_BY_STATUS_CODE[result.statusCode] ?? "error"));

    return {
      status: "error",
      reason,
      message: result.message,
      ...(result.retryAfterSeconds === undefined
        ? {}
        : { retryAfterSeconds: result.retryAfterSeconds }),
    };
  }

  const data = response.safeParse(result.data);

  return data.success
    ? { status: "success", data: data.data }
    : { status: "error", reason: "error", message: GENERIC_ERROR_MESSAGE };
};

export { requestDocumentComments };
