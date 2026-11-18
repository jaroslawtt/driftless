import {
  DocumentErrorMessage,
  DocumentExportErrorCode,
  ExportLimit,
} from "@shared/index";
import { HTTPException } from "hono/http-exception";
import {
  DocumentExportBusyError,
  DocumentExportInProgressError,
  DocumentExportInTrashError,
  DocumentExportUnavailableError,
} from "../../exceptions/exceptions";
import { HttpCode } from "~/libs/enums/enums";
import { HttpError } from "~/libs/exceptions/exceptions";
import { RateLimitedError } from "~/libs/packages/rate-limiter/rate-limiter";
import { DocumentNotFoundError } from "~/packages/documents/documents";

const RATE_LIMITED_MESSAGE = "Too many exports. Try again shortly.";

const IN_TRASH_MESSAGE =
  "The document is in Trash. Restore it first, or export all documents.";

const IN_PROGRESS_MESSAGE =
  "An export is already running. Wait for it to finish.";

const BUSY_MESSAGE = "The server is busy with other exports. Try again later.";

const UNAVAILABLE_MESSAGE = "Exporting several documents is not available.";

const withCode = (
  status: 409 | 503,
  body: { code: string; message: string },
  cause: unknown,
  headers: Record<string, string> = {},
): HTTPException =>
  // HttpError answers `{ message }` only, so a refusal with a `code` goes
  // through Hono's HTTPException, which the server application lets through.
  new HTTPException(status, {
    cause,
    res: Response.json(body, { headers, status }),
  });

// The domain errors of the export as ADR-0025's answers (decision 7): no
// access, a stranger's and a missing document are one 404; a document in
// Trash for its owner, a running export of the user are 409 with a `code`;
// a busy process and a Bun without streaming backpressure are 503 with a
// `code` (the busy one with a constant Retry-After); a spent limiter is a
// 429 with Retry-After. Any other error is returned unchanged.
const toDocumentExportHttpError = (error: unknown): unknown => {
  if (error instanceof DocumentNotFoundError) {
    return new HttpError({
      cause: error,
      message: DocumentErrorMessage.NOT_FOUND,
      status: HttpCode.NOT_FOUND,
    });
  }

  if (error instanceof DocumentExportInTrashError) {
    return withCode(
      HttpCode.CONFLICT,
      {
        code: DocumentExportErrorCode.DOCUMENT_IN_TRASH,
        message: IN_TRASH_MESSAGE,
      },
      error,
    );
  }

  if (error instanceof DocumentExportInProgressError) {
    return withCode(
      HttpCode.CONFLICT,
      {
        code: DocumentExportErrorCode.EXPORT_IN_PROGRESS,
        message: IN_PROGRESS_MESSAGE,
      },
      error,
    );
  }

  if (error instanceof DocumentExportBusyError) {
    return withCode(
      HttpCode.SERVICE_UNAVAILABLE,
      { code: DocumentExportErrorCode.EXPORT_BUSY, message: BUSY_MESSAGE },
      error,
      { "Retry-After": String(ExportLimit.BUSY_RETRY_AFTER_SECONDS) },
    );
  }

  if (error instanceof DocumentExportUnavailableError) {
    return withCode(
      HttpCode.SERVICE_UNAVAILABLE,
      {
        code: DocumentExportErrorCode.EXPORT_UNAVAILABLE,
        message: UNAVAILABLE_MESSAGE,
      },
      error,
    );
  }

  if (error instanceof RateLimitedError) {
    return new HttpError({
      cause: error,
      headers: { "Retry-After": String(error.retryAfterSeconds) },
      message: RATE_LIMITED_MESSAGE,
      status: HttpCode.TOO_MANY_REQUESTS,
    });
  }

  return error;
};

export { toDocumentExportHttpError };
