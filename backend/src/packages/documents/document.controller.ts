import {
  documentBulkValidationSchema,
  DocumentErrorMessage,
  type DocumentTrashResponseDto,
  type DocumentListResponseDto,
  type DocumentResponseDto,
  documentCreateValidationSchema,
  documentListQueryValidationSchema,
  documentMoveValidationSchema,
  DocumentValidationRule,
  SpaceRule,
} from "@shared/index";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { type DocumentService } from "./document.service";
import {
  DocumentForbiddenError,
  DocumentInTrashError,
  DocumentNotFoundError,
  DocumentNotInTrashError,
  DocumentStateInvalidError,
} from "./libs/exceptions/exceptions";
import { type DocumentLifecycleAction } from "./libs/types/types";
import { DocumentsApiPath, HttpCode } from "~/libs/enums/enums";
import { HttpError } from "~/libs/exceptions/exceptions";
import { type SessionPlugin } from "~/libs/plugins/plugins";
import { toSpaceHttpError } from "~/packages/spaces/spaces";

type Constructor = {
  documentService: Pick<
    DocumentService,
    "create" | "find" | "findAll" | "move" | "purge" | DocumentLifecycleAction
  >;
  sessionPlugin: SessionPlugin;
};

// The body of the archive, unarchive, trash, restore and purge routes: at
// most BULK_IDS_MAX ids of 36 characters with quotes and commas is under
// 2 KiB.
// A larger body is refused before it is read (ADR-0011, decision 5).
const BULK_BODY_MAX_BYTES = 4096;

// Each lifecycle route and the service method behind it. All answer 204
// but trash, which answers 200 `{ unpublishedIds }`.
const LIFECYCLE_ROUTES = [
  [DocumentsApiPath.ARCHIVE, "archive"],
  [DocumentsApiPath.UNARCHIVE, "unarchive"],
  [DocumentsApiPath.TRASH, "trash"],
  [DocumentsApiPath.RESTORE, "restore"],
  [DocumentsApiPath.PURGE, "purge"],
] as const satisfies readonly (readonly [
  string,
  "purge" | DocumentLifecycleAction,
])[];

// Room for the base64 state of POST /documents, up to
// DocumentValidationRule.STATE_MAX_LENGTH characters. A larger body is
// refused before it is read or parsed.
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

// The service's domain errors become the answers ADR-0007, ADR-0008,
// ADR-0010 and ADR-0011 fix: a missing document or one the caller has no
// access to is one 404, a member's archive, trash or purge a 403, an
// archive of a document in Trash or a purge of one out of it a 409, a new
// document's state that is not a valid document a 422.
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

  if (error instanceof DocumentInTrashError) {
    return new HttpError({
      cause: error,
      message: DocumentErrorMessage.IN_TRASH,
      status: HttpCode.CONFLICT,
    });
  }

  if (error instanceof DocumentNotInTrashError) {
    return new HttpError({
      cause: error,
      message: DocumentErrorMessage.NOT_IN_TRASH,
      status: HttpCode.CONFLICT,
    });
  }

  if (error instanceof DocumentStateInvalidError) {
    return new HttpError({
      cause: error,
      message: DocumentErrorMessage.INVALID_PAYLOAD,
      status: HttpCode.UNPROCESSABLE_ENTITY,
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

    const limitBulkBody = bodyLimit({
      maxSize: BULK_BODY_MAX_BYTES,
      onError: () => {
        throw new HttpError({
          message: DocumentErrorMessage.INVALID_IDS,
          status: HttpCode.CONTENT_TOO_LARGE,
        });
      },
    });

    // Move (ADR-0020, decisions 3 and 6): owner only, all or nothing, 204.
    // The body is ids and a place, so it has a limit and a message of its
    // own; a SpaceError becomes its 404 or 409 with a `code`.
    this.routes.post(
      DocumentsApiPath.MOVE,
      sessionPlugin,
      bodyLimit({
        maxSize: SpaceRule.REQUEST_BODY_MAX_BYTES,
        onError: () => {
          throw new HttpError({
            message: DocumentErrorMessage.INVALID_MOVE,
            status: HttpCode.CONTENT_TOO_LARGE,
          });
        },
      }),
      async (context) => {
        const payload = documentMoveValidationSchema.safeParse(
          await context.req.json().catch(() => null),
        );

        if (!payload.success) {
          return context.json(
            { message: DocumentErrorMessage.INVALID_MOVE },
            HttpCode.UNPROCESSABLE_ENTITY,
          );
        }

        await documentService
          .move({ ...payload.data, userId: context.get("user").id })
          .catch((error: unknown) => {
            throw toHttpError(toSpaceHttpError(error));
          });

        return context.body(null, HttpCode.NO_CONTENT);
      },
    );

    // Archive, unarchive, trash, restore, purge (ADR-0011, decision 5): one
    // route each for one document and for a selection, all or nothing, 204.
    for (const [path, method] of LIFECYCLE_ROUTES) {
      this.routes.post(path, sessionPlugin, limitBulkBody, async (context) => {
        const payload = await context.req.json().catch(() => null);
        const result = documentBulkValidationSchema.safeParse(payload);

        if (!result.success) {
          return context.json(
            { message: DocumentErrorMessage.INVALID_IDS },
            HttpCode.UNPROCESSABLE_ENTITY,
          );
        }

        const change = {
          ids: result.data.ids,
          userId: context.get("user").id,
        };

        // Trash answers which publications it took away (ADR-0029,
        // decision 9); the others stay 204.
        if (method === "trash") {
          const trashed = await documentService
            .trash(change)
            .catch((error: unknown) => {
              throw toHttpError(error);
            });

          return context.json(trashed satisfies DocumentTrashResponseDto);
        }

        await documentService[method](change).catch((error: unknown) => {
          throw toHttpError(error);
        });

        return context.body(null, HttpCode.NO_CONTENT);
      });
    }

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

        const { document, isCreated } = await documentService
          .create({
            ownerId: context.get("user").id,
            payload: result.data,
          })
          .catch((error: unknown) => {
            // A create into a space refuses as the move does (ADR-0020).
            throw toHttpError(toSpaceHttpError(error));
          });

        // 201 when this request made the document; 200 when its draft id
        // already had one (a repeat): the same body, nothing created.
        return context.json(
          document satisfies DocumentResponseDto,
          isCreated ? HttpCode.CREATED : HttpCode.OK,
        );
      },
    );

    this.routes.get(DocumentsApiPath.ROOT, sessionPlugin, async (context) => {
      // Every value of every key: `?page=1&page=2` has no single meaning, so
      // a repeat of any key of the list query schema (the page, the scope,
      // the filters and the sort) is a 422 rather than whichever value comes
      // first. Keys the schema does not name are ignored, repeated or not.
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

      const list = await documentService
        .findAll({
          ...result.data,
          userId: context.get("user").id,
        })
        .catch((error: unknown) => {
          throw toHttpError(toSpaceHttpError(error));
        });

      return context.json(list satisfies DocumentListResponseDto);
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
  }
}

export { DocumentController };
