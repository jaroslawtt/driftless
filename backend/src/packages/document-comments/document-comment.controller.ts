import {
  DocumentCommentLimit,
  documentCommentEditValidationSchema,
  documentCommentListQueryValidationSchema,
  DocumentCommentsApiPath,
  documentCommentReplyValidationSchema,
  documentCommentThreadCreateValidationSchema,
  DocumentCommentErrorCode,
  DocumentCommentUnprocessableCode,
  documentMentionableQueryValidationSchema,
} from "@shared/index";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { type DocumentCommentService } from "./document-comment.service";
import { DocumentCommentError } from "./libs/exceptions/exceptions";
import { HttpCode } from "~/libs/enums/enums";
import { HttpError } from "~/libs/exceptions/exceptions";
import { type SessionPlugin } from "~/libs/plugins/plugins";

type Constructor = {
  documentCommentService: Pick<
    DocumentCommentService,
    | "list"
    | "find"
    | "createThread"
    | "reply"
    | "edit"
    | "deleteComment"
    | "resolve"
    | "reopen"
    | "mentionable"
  >;
  sessionPlugin: SessionPlugin;
};

const notFound = (message: string): HttpError =>
  new HttpError({ message, status: HttpCode.NOT_FOUND });

// A malformed id is the same 404 as a missing one.
const readId = (value: string, message: string): string => {
  if (!z.guid().safeParse(value).success) throw notFound(message);

  return value;
};

const STATUS = {
  "comment-not-found": HttpCode.NOT_FOUND,
  forbidden: HttpCode.FORBIDDEN,
  "invalid-anchor": HttpCode.UNPROCESSABLE_ENTITY,
  "not-found": HttpCode.NOT_FOUND,
  "rate-limited": HttpCode.TOO_MANY_REQUESTS,
  "thread-not-found": HttpCode.NOT_FOUND,
} as const;

// Every value of `DocumentCommentErrorCode` is a 409; ADR-0021's 422 code is
// kept apart so it never lands in this set.
const CODES = new Set<string>(Object.values(DocumentCommentErrorCode));
const UNPROCESSABLE_CODES = new Set<string>(
  Object.values(DocumentCommentUnprocessableCode),
);

const invalid = (context: Context): Response =>
  context.json(
    { message: "Invalid comment payload" },
    HttpCode.UNPROCESSABLE_ENTITY,
  );

// 409 and the 422 of a mention carry a machine-readable `code` next to the
// message (ADR-0019, "API"; ADR-0021, decision 5);
// HttpError answers `{ message }` only, so the code goes through Hono's
// HTTPException, which the server application lets through as it is.
const mapError = (error: unknown): never => {
  if (!(error instanceof DocumentCommentError)) throw error;

  if (CODES.has(error.code)) {
    throw new HTTPException(HttpCode.CONFLICT, {
      res: Response.json(
        { code: error.code, message: error.message },
        { status: HttpCode.CONFLICT },
      ),
      cause: error,
    });
  }

  if (UNPROCESSABLE_CODES.has(error.code)) {
    throw new HTTPException(HttpCode.UNPROCESSABLE_ENTITY, {
      res: Response.json(
        { code: error.code, message: error.message },
        { status: HttpCode.UNPROCESSABLE_ENTITY },
      ),
      cause: error,
    });
  }

  const status = STATUS[error.code as keyof typeof STATUS];

  throw new HttpError({
    message: error.message,
    status,
    ...(error.retryAfterSeconds === undefined
      ? {}
      : { headers: { "Retry-After": String(error.retryAfterSeconds) } }),
    cause: error,
  });
};

class DocumentCommentController {
  public routes = new Hono();

  public constructor({
    documentCommentService: service,
    sessionPlugin,
  }: Constructor) {
    const limit = bodyLimit({
      maxSize: DocumentCommentLimit.REQUEST_BODY_MAX_BYTES,
      onError: () => {
        throw new HttpError({
          message: "Invalid comment payload",
          status: HttpCode.CONTENT_TOO_LARGE,
        });
      },
    });
    this.routes.get(
      DocumentCommentsApiPath.ROOT,
      sessionPlugin,
      async (context) => {
        const queries = context.req.queries();
        const query = documentCommentListQueryValidationSchema.safeParse(
          context.req.query(),
        );

        if (
          !query.success ||
          Object.values(queries).some((values) => values.length > 1)
        ) {
          return context.json(
            { message: "Invalid comment query" },
            HttpCode.UNPROCESSABLE_ENTITY,
          );
        }

        return context.json(
          await service
            .list({
              documentId: readId(context.req.param("id"), "Document not found"),
              query: query.data,
              userId: context.get("user").id,
            })
            .catch(mapError),
        );
      },
    );

    // The candidates of an "@" (ADR-0021, decision 5): every role, no email.
    this.routes.get(
      DocumentCommentsApiPath.MENTIONABLE,
      sessionPlugin,
      async (context) => {
        const query = documentMentionableQueryValidationSchema.safeParse(
          context.req.query(),
        );

        if (
          !query.success ||
          Object.values(context.req.queries()).some(
            (values) => values.length > 1,
          )
        ) {
          return context.json(
            { message: "Invalid mention query" },
            HttpCode.UNPROCESSABLE_ENTITY,
          );
        }

        return context.json(
          await service
            .mentionable({
              documentId: readId(context.req.param("id"), "Document not found"),
              q: query.data.q,
              userId: context.get("user").id,
            })
            .catch(mapError),
        );
      },
    );

    this.routes.get(
      DocumentCommentsApiPath.$THREAD_ID,
      sessionPlugin,
      async (context) =>
        context.json(
          await service
            .find({
              documentId: readId(context.req.param("id"), "Document not found"),
              threadId: readId(
                context.req.param("threadId"),
                "Comment thread not found",
              ),
              userId: context.get("user").id,
            })
            .catch(mapError),
        ),
    );

    this.routes.post(
      DocumentCommentsApiPath.ROOT,
      sessionPlugin,
      limit,
      async (context) => {
        const payload = documentCommentThreadCreateValidationSchema.safeParse(
          await context.req.json().catch(() => null),
        );

        if (!payload.success) return invalid(context);

        const result = await service
          .createThread({
            documentId: readId(context.req.param("id"), "Document not found"),
            payload: payload.data,
            userId: context.get("user").id,
          })
          .catch(mapError);

        return context.json(
          result.detail,
          result.created ? HttpCode.CREATED : HttpCode.OK,
        );
      },
    );

    this.routes.post(
      DocumentCommentsApiPath.$THREAD_ID_COMMENTS,
      sessionPlugin,
      limit,
      async (context) => {
        const payload = documentCommentReplyValidationSchema.safeParse(
          await context.req.json().catch(() => null),
        );

        if (!payload.success) return invalid(context);

        const result = await service
          .reply({
            documentId: readId(context.req.param("id"), "Document not found"),
            payload: payload.data,
            threadId: readId(
              context.req.param("threadId"),
              "Comment thread not found",
            ),
            userId: context.get("user").id,
          })
          .catch(mapError);

        return context.json(
          result.detail,
          result.created ? HttpCode.CREATED : HttpCode.OK,
        );
      },
    );

    this.routes.patch(
      DocumentCommentsApiPath.$THREAD_ID_COMMENT_ID,
      sessionPlugin,
      limit,
      async (context) => {
        const payload = documentCommentEditValidationSchema.safeParse(
          await context.req.json().catch(() => null),
        );

        if (!payload.success) return invalid(context);

        return context.json(
          await service
            .edit({
              commentId: readId(
                context.req.param("commentId"),
                "Comment not found",
              ),
              documentId: readId(context.req.param("id"), "Document not found"),
              payload: payload.data,
              threadId: readId(
                context.req.param("threadId"),
                "Comment thread not found",
              ),
              userId: context.get("user").id,
            })
            .catch(mapError),
        );
      },
    );

    this.routes.delete(
      DocumentCommentsApiPath.$THREAD_ID_COMMENT_ID,
      sessionPlugin,
      limit,
      async (context) => {
        await service
          .deleteComment({
            commentId: readId(
              context.req.param("commentId"),
              "Comment not found",
            ),
            documentId: readId(context.req.param("id"), "Document not found"),
            threadId: readId(
              context.req.param("threadId"),
              "Comment thread not found",
            ),
            userId: context.get("user").id,
          })
          .catch(mapError);

        return context.body(null, HttpCode.NO_CONTENT);
      },
    );

    for (const [path, action] of [
      [DocumentCommentsApiPath.$THREAD_ID_RESOLVE, "resolve"],
      [DocumentCommentsApiPath.$THREAD_ID_REOPEN, "reopen"],
    ] as const) {
      this.routes.post(path, sessionPlugin, limit, async (context) =>
        context.json(
          await service[action]({
            documentId: readId(context.req.param("id"), "Document not found"),
            threadId: readId(
              context.req.param("threadId"),
              "Comment thread not found",
            ),
            userId: context.get("user").id,
          }).catch(mapError),
        ),
      );
    }
  }
}

export { DocumentCommentController };
