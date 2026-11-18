import {
  DocumentErrorMessage,
  DocumentExportErrorCode,
  DocumentExportFormat,
  DocumentsApiPath,
  documentExportQueryValidationSchema,
} from "@shared/index";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { type DocumentExportService } from "./document-export.service";
import { DocumentExportInTrashError } from "./libs/exceptions/exceptions";
import { HttpCode } from "~/libs/enums/enums";
import { HttpError } from "~/libs/exceptions/exceptions";
import { getContentDisposition } from "~/libs/helpers/helpers";
import { RateLimitedError } from "~/libs/packages/rate-limiter/rate-limiter";
import { type SessionPlugin } from "~/libs/plugins/plugins";
import { DocumentNotFoundError } from "~/packages/documents/documents";

type Constructor = {
  documentExportService: Pick<DocumentExportService, "exportDocument">;
  sessionPlugin: SessionPlugin;
};

const RATE_LIMITED_MESSAGE = "Too many exports. Try again shortly.";

const IN_TRASH_MESSAGE =
  "The document is in Trash. Restore it first, or export all documents.";

const notFound = (cause?: unknown): HttpError => {
  return new HttpError({
    cause,
    message: DocumentErrorMessage.NOT_FOUND,
    status: HttpCode.NOT_FOUND,
  });
};

// A malformed id is the same 404 as a missing one.
const documentIdSchema = z.guid();

// The service's domain errors as ADR-0025's answers: no access, a stranger's
// and a missing document are one 404, the owner's document in Trash is a
// 409 with a `code` (HttpError answers `{ message }` only, so the code goes
// through Hono's HTTPException), a spent limiter is a 429 with Retry-After.
const toHttpError = (error: unknown): unknown => {
  if (error instanceof DocumentNotFoundError) {
    return notFound(error);
  }

  if (error instanceof DocumentExportInTrashError) {
    return new HTTPException(HttpCode.CONFLICT, {
      cause: error,
      res: Response.json(
        {
          code: DocumentExportErrorCode.DOCUMENT_IN_TRASH,
          message: IN_TRASH_MESSAGE,
        },
        { status: HttpCode.CONFLICT },
      ),
    });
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

// GET /documents/:id/export (ADR-0025, decisions 7 to 9): any reader of the
// document, a viewer too, gets a Markdown or HTML file, or a zip with
// `assets/`. Mounted under /documents next to the documents controller.
class DocumentExportController {
  public routes = new Hono();

  public constructor({ documentExportService, sessionPlugin }: Constructor) {
    this.routes.get(
      DocumentsApiPath.$ID_EXPORT,
      sessionPlugin,
      async (context) => {
        // A repeated key is a 422 as an unknown one is.
        const query = context.req.queries();
        const isRepeated = Object.values(query).some(
          (values) => values.length > 1,
        );
        const result = documentExportQueryValidationSchema.safeParse(
          Object.fromEntries(
            Object.entries(query).map(([key, values]) => [key, values[0]]),
          ),
        );

        if (isRepeated || !result.success) {
          return context.json(
            { message: DocumentErrorMessage.INVALID_EXPORT_QUERY },
            HttpCode.UNPROCESSABLE_ENTITY,
          );
        }

        const id = documentIdSchema.safeParse(context.req.param("id"));

        if (!id.success) {
          throw notFound();
        }

        const outcome = await documentExportService
          .exportDocument({
            documentId: id.data,
            format: result.data.format,
            isPreflight: result.data.preflight === "1",
            userId: context.get("user").id,
          })
          .catch((error: unknown) => {
            throw toHttpError(error);
          });

        if (outcome.type === "preflight") {
          return context.body(null, HttpCode.NO_CONTENT, {
            "Cache-Control": "private, no-store",
          });
        }

        return new Response(outcome.body, {
          headers: {
            "Cache-Control": "private, no-store",
            "Content-Disposition": getContentDisposition({
              isInline: false,
              name: outcome.fileName,
            }),
            "Content-Type": outcome.contentType,
            "X-Content-Type-Options": "nosniff",
            ...(result.data.format === DocumentExportFormat.HTML
              ? { "Content-Security-Policy": "default-src 'none'; sandbox" }
              : {}),
          },
        });
      },
    );
  }
}

export { DocumentExportController };
