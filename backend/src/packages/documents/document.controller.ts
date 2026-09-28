import {
  DocumentErrorMessage,
  type DocumentListResponseDto,
  type DocumentResponseDto,
  type DocumentSharedListResponseDto,
  documentCreateValidationSchema,
  documentListQueryValidationSchema,
  documentUpdateValidationSchema,
  DocumentValidationRule,
  type DocumentVersionConflictResponseDto,
} from "@shared/index";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { type DocumentService } from "./document.service";
import {
  DocumentForbiddenError,
  DocumentNotFoundError,
  DocumentVersionConflictError,
} from "./libs/exceptions/exceptions";
import { DocumentsApiPath, HttpCode } from "~/libs/enums/enums";
import { HttpError } from "~/libs/exceptions/exceptions";
import { type SessionPlugin } from "~/libs/plugins/plugins";

type Constructor = {
  documentService: Pick<
    DocumentService,
    "create" | "find" | "findAll" | "update"
  >;
  sessionPlugin: SessionPlugin;
};

// Room for the title and JSON escaping around content that itself may take
// CONTENT_MAX_BYTES. A larger body is refused before it is read or parsed.
const BODY_MAX_BYTES = DocumentValidationRule.CONTENT_MAX_BYTES * 2;

// A malformed id cannot name a document; it gets the same 404 as a missing
// one instead of a database error.
const documentIdSchema = z.guid();

const LIST_QUERY_KEYS = documentListQueryValidationSchema.keyof().options;

const notFound = (cause?: unknown): HttpError => {
  return new HttpError({
    cause,
    message: DocumentErrorMessage.NOT_FOUND,
    status: HttpCode.NOT_FOUND,
  });
};

const readId = (id: string): string => {
  const result = documentIdSchema.safeParse(id);

  if (!result.success) {
    throw notFound();
  }

  return result.data;
};

// The service's domain errors become the answers ADR-0007 and ADR-0008 fix:
// a missing document or one the caller has no access to is one 404, a
// viewer's save a 403. The stale version's 409 carries more than
// `{ message }` and is answered by the route itself.
const toHttpError = (error: unknown): unknown => {
  if (error instanceof DocumentNotFoundError) {
    return notFound(error);
  }

  if (error instanceof DocumentForbiddenError) {
    return new HttpError({
      cause: error,
      message: DocumentErrorMessage.FORBIDDEN,
      status: HttpCode.FORBIDDEN,
    });
  }

  return error;
};

class DocumentController {
  public routes = new Hono();

  public constructor({ documentService, sessionPlugin }: Constructor) {
    const limitBody = bodyLimit({
      maxSize: BODY_MAX_BYTES,
      onError: () => {
        throw new HttpError({
          message: DocumentErrorMessage.INVALID_PAYLOAD,
          status: HttpCode.CONTENT_TOO_LARGE,
        });
      },
    });

    // The session plugin goes first: without a session the answer is 401
    // and the body is never read.
    this.routes.post(
      DocumentsApiPath.ROOT,
      sessionPlugin,
      limitBody,
      async (context) => {
        const payload = await context.req.json().catch(() => null);
        const result = documentCreateValidationSchema.safeParse(payload);

        if (!result.success) {
          return context.json(
            { message: DocumentErrorMessage.INVALID_PAYLOAD },
            HttpCode.UNPROCESSABLE_ENTITY,
          );
        }

        const document = await documentService.create({
          ownerId: context.get("user").id,
          payload: result.data,
        });

        return context.json(
          document satisfies DocumentResponseDto,
          HttpCode.CREATED,
        );
      },
    );

    this.routes.get(DocumentsApiPath.ROOT, sessionPlugin, async (context) => {
      // Every value of every key: `?page=1&page=2` has no single meaning, so
      // a repeated page, pageSize or scope is a 422 rather than whichever
      // value comes first. Other keys are ignored, repeated or not.
      const query = context.req.queries();
      const isRepeated = LIST_QUERY_KEYS.some(
        (key) => (query[key]?.length ?? 0) > 1,
      );
      const result = documentListQueryValidationSchema.safeParse(
        Object.fromEntries(
          Object.entries(query).map(([key, values]) => [key, values[0]]),
        ),
      );

      if (isRepeated || !result.success) {
        return context.json(
          { message: DocumentErrorMessage.INVALID_QUERY },
          HttpCode.UNPROCESSABLE_ENTITY,
        );
      }

      const list = await documentService.findAll({
        ...result.data,
        userId: context.get("user").id,
      });

      return context.json(
        list satisfies DocumentListResponseDto | DocumentSharedListResponseDto,
      );
    });

    this.routes.get(DocumentsApiPath.$ID, sessionPlugin, async (context) => {
      const document = await documentService
        .find({
          id: readId(context.req.param("id")),
          userId: context.get("user").id,
        })
        .catch((error: unknown) => {
          throw toHttpError(error);
        });

      return context.json(document satisfies DocumentResponseDto);
    });

    this.routes.patch(
      DocumentsApiPath.$ID,
      sessionPlugin,
      limitBody,
      async (context) => {
        const id = readId(context.req.param("id"));
        const payload = await context.req.json().catch(() => null);
        const result = documentUpdateValidationSchema.safeParse(payload);

        if (!result.success) {
          return context.json(
            { message: DocumentErrorMessage.INVALID_PAYLOAD },
            HttpCode.UNPROCESSABLE_ENTITY,
          );
        }

        try {
          const document = await documentService.update({
            id,
            userId: context.get("user").id,
            payload: result.data,
          });

          return context.json(document satisfies DocumentResponseDto);
        } catch (error: unknown) {
          // The 409 carries more than `{ message }`, so it is answered here
          // rather than through HttpError.
          if (error instanceof DocumentVersionConflictError) {
            return context.json(
              {
                message: DocumentErrorMessage.VERSION_CONFLICT,
                version: error.currentVersion,
              } satisfies DocumentVersionConflictResponseDto,
              HttpCode.CONFLICT,
            );
          }

          throw toHttpError(error);
        }
      },
    );
  }
}

export { DocumentController };
