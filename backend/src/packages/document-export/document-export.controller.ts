import {
  DocumentErrorMessage,
  DocumentExportFormat,
  DocumentsApiPath,
  documentExportQueryValidationSchema,
  documentExportSetQueryValidationSchema,
} from "@shared/index";
import { type Context, Hono } from "hono";
import { z } from "zod";
import { type DocumentExportService } from "./document-export.service";
import { toDocumentExportHttpError } from "./libs/helpers/helpers";
import { HttpCode } from "~/libs/enums/enums";
import { HttpError } from "~/libs/exceptions/exceptions";
import { getContentDisposition } from "~/libs/helpers/helpers";
import { type SessionPlugin } from "~/libs/plugins/plugins";
import { toSpaceHttpError } from "~/packages/spaces/spaces";

type Constructor = {
  documentExportService: Pick<
    DocumentExportService,
    "exportDocument" | "exportSet"
  >;
  sessionPlugin: SessionPlugin;
};

const notFound = (cause?: unknown): HttpError => {
  return new HttpError({
    cause,
    message: DocumentErrorMessage.NOT_FOUND,
    status: HttpCode.NOT_FOUND,
  });
};

// A malformed id is the same 404 as a missing one.
const documentIdSchema = z.guid();

// The idle timeout of Bun (10 seconds) ends a connection that is silent, and
// a client reading a large archive slowly is silent for the server's side;
// a set export lifts it for its own request (ADR-0025, decision 6). Tests
// call the application with no server, and there is nothing to lift.
const liftIdleTimeout = (context: Context): void => {
  const server: unknown = context.env;

  if (
    typeof server === "object" &&
    server !== null &&
    "timeout" in server &&
    typeof server.timeout === "function"
  ) {
    server.timeout(context.req.raw, 0);
  }
};

// The query of a request, a repeated key as 422 as an unknown one is.
const readQuery = (context: Context): Record<string, string> | null => {
  const query = context.req.queries();

  if (Object.values(query).some((values) => values.length > 1)) {
    return null;
  }

  return Object.fromEntries(
    Object.entries(query).map(([key, values]) => [key, values[0] ?? ""]),
  );
};

// GET /documents/:id/export (ADR-0025, decisions 7 to 9): any reader of the
// document, a viewer too, gets a Markdown or HTML file, or a zip with
// `assets/`. Mounted under /documents next to the documents controller.
class DocumentExportController {
  public routes = new Hono();

  public constructor({ documentExportService, sessionPlugin }: Constructor) {
    // Before `/:id` of the documents controller, which this controller is
    // mounted ahead of: `export` is no id.
    this.routes.get(DocumentsApiPath.EXPORT, sessionPlugin, async (context) => {
      const query = readQuery(context);
      const result = documentExportSetQueryValidationSchema.safeParse(query);

      if (query === null || !result.success) {
        return context.json(
          { message: DocumentErrorMessage.INVALID_EXPORT_QUERY },
          HttpCode.UNPROCESSABLE_ENTITY,
        );
      }

      const isPreflight = result.data.preflight === "1";

      if (!isPreflight) {
        liftIdleTimeout(context);
      }

      const outcome = await documentExportService
        .exportSet({
          format: result.data.format,
          ids: "ids" in result.data ? result.data.ids : undefined,
          isPreflight,
          scope: result.data.scope,
          signal: context.req.raw.signal,
          spaceId: "space" in result.data ? result.data.space : undefined,
          userId: context.get("user").id,
        })
        .catch((error: unknown) => {
          throw toSpaceHttpError(toDocumentExportHttpError(error));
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
        },
      });
    });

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
            throw toDocumentExportHttpError(error);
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
