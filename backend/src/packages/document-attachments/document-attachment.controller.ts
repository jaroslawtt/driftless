import {
  ATTACHMENT_IMAGE_TYPES,
  ATTACHMENT_NAME_HEADER,
  AttachmentErrorCode,
  AttachmentKind,
  AttachmentsApiPath,
  attachmentCopyValidationSchema,
} from "@shared/index";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { type DocumentAttachmentService } from "./document-attachment.service";
import { DocumentAttachmentError } from "./libs/exceptions/exceptions";
import { getContentDisposition } from "./libs/helpers/helpers";
import { HttpCode } from "~/libs/enums/enums";
import { HttpError } from "~/libs/exceptions/exceptions";
import { type SessionPlugin } from "~/libs/plugins/plugins";

type Constructor = {
  documentAttachmentService: Pick<
    DocumentAttachmentService,
    "copy" | "delete" | "find" | "list" | "read" | "upload"
  >;
  sessionPlugin: SessionPlugin;
};

// The copy request is `{ sourceAttachmentId }`.
const COPY_BODY_MAX_BYTES = 1024;

const STATUS = {
  "bad-length": HttpCode.BAD_REQUEST,
  forbidden: HttpCode.FORBIDDEN,
  "length-required": HttpCode.LENGTH_REQUIRED,
  "not-found": HttpCode.NOT_FOUND,
  "rate-limited": HttpCode.TOO_MANY_REQUESTS,
} as const;

// The codes of ADR-0022's table and their statuses.
const CODE_STATUS = {
  [AttachmentErrorCode.FILE_TOO_LARGE]: HttpCode.CONTENT_TOO_LARGE,
  [AttachmentErrorCode.IMAGE_TOO_LARGE]: HttpCode.CONTENT_TOO_LARGE,
  [AttachmentErrorCode.INVALID_NAME]: HttpCode.UNPROCESSABLE_ENTITY,
  [AttachmentErrorCode.INVALID_IMAGE]: HttpCode.UNPROCESSABLE_ENTITY,
  [AttachmentErrorCode.IMAGE_DIMENSIONS]: HttpCode.UNPROCESSABLE_ENTITY,
  [AttachmentErrorCode.DOCUMENT_LIMIT]: HttpCode.CONFLICT,
  [AttachmentErrorCode.OWNER_QUOTA]: HttpCode.CONFLICT,
  [AttachmentErrorCode.STORAGE_UNAVAILABLE]: HttpCode.SERVICE_UNAVAILABLE,
} as const;

const notFound = (message: string): HttpError =>
  new HttpError({ message, status: HttpCode.NOT_FOUND });

// A malformed id is the same 404 as a missing one.
const readId = (value: string, message: string): string => {
  if (!z.guid().safeParse(value).success) throw notFound(message);

  return value;
};

// A refusal with a `code` carries it next to the message; HttpError answers
// `{ message }` only, so the code goes through Hono's HTTPException.
const mapError = (error: unknown): never => {
  if (!(error instanceof DocumentAttachmentError)) throw error;

  if (error.code in CODE_STATUS) {
    const status = CODE_STATUS[error.code as keyof typeof CODE_STATUS];

    throw new HTTPException(status, {
      res: Response.json(
        { code: error.code, message: error.message },
        { status },
      ),
      cause: error,
    });
  }

  throw new HttpError({
    message: error.message,
    status: STATUS[error.code as keyof typeof STATUS],
    ...(error.retryAfterSeconds === undefined
      ? {}
      : { headers: { "Retry-After": String(error.retryAfterSeconds) } }),
    cause: error,
  });
};

// `Content-Length` of the request: a plain count of bytes, or null.
const readContentLength = (context: Context): null | number => {
  const value = context.req.header("content-length");

  if (value === undefined) return null;

  if (!/^\d{1,15}$/.test(value)) {
    throw new DocumentAttachmentError("bad-length");
  }

  return Number(value);
};

const isImageType = (value: string): boolean =>
  (ATTACHMENT_IMAGE_TYPES as readonly string[]).includes(value);

// The ETag is the content hash in quotes; `If-None-Match` may list several,
// weak or not, or `*`.
const matchesEtag = (header: string | undefined, etag: string): boolean =>
  header !== undefined &&
  header
    .split(",")
    .map((part) => part.trim().replace(/^W\//, ""))
    .some((part) => part === "*" || part === etag);

const SECURITY_HEADERS = {
  "Cache-Control": "private, no-cache",
  "Content-Security-Policy": "default-src 'none'; sandbox",
  "X-Content-Type-Options": "nosniff",
} as const;

class DocumentAttachmentController {
  public routes = new Hono();

  public constructor({
    documentAttachmentService: service,
    sessionPlugin,
  }: Constructor) {
    this.routes.get(AttachmentsApiPath.ROOT, sessionPlugin, async (context) =>
      context.json(
        await service
          .list({
            documentId: readId(context.req.param("id"), "Document not found"),
            userId: context.get("user").id,
          })
          .catch(mapError),
      ),
    );

    // The body is read as a stream, after the access check (ADR-0022,
    // decision 8): no body parser, no `bodyLimit`.
    this.routes.post(
      AttachmentsApiPath.ROOT,
      sessionPlugin,
      async (context) => {
        const documentId = readId(
          context.req.param("id"),
          "Document not found",
        );
        let contentLength: null | number = null;

        // A malformed header is refused after the access check, like a
        // missing one, so it is read inside the service's order of refusals.
        let lengthError: DocumentAttachmentError | null = null;

        try {
          contentLength = readContentLength(context);
        } catch (error) {
          lengthError = error as DocumentAttachmentError;
        }

        return context.json(
          await service
            .upload({
              body: context.req.raw.body,
              contentLength,
              documentId,
              lengthError,
              nameHeader: context.req.header(ATTACHMENT_NAME_HEADER),
              userId: context.get("user").id,
            })
            .catch(mapError),
          HttpCode.CREATED,
        );
      },
    );

    this.routes.post(
      AttachmentsApiPath.COPY,
      sessionPlugin,
      bodyLimit({
        maxSize: COPY_BODY_MAX_BYTES,
        onError: () => {
          throw new HttpError({
            message: "Invalid attachment payload",
            status: HttpCode.CONTENT_TOO_LARGE,
          });
        },
      }),
      async (context) => {
        const body = attachmentCopyValidationSchema.safeParse(
          await context.req.json().catch(() => null),
        );

        if (!body.success) {
          return context.json(
            { message: "Invalid attachment payload" },
            HttpCode.UNPROCESSABLE_ENTITY,
          );
        }

        return context.json(
          await service
            .copy({
              documentId: readId(context.req.param("id"), "Document not found"),
              sourceAttachmentId: body.data.sourceAttachmentId,
              userId: context.get("user").id,
            })
            .catch(mapError),
          HttpCode.CREATED,
        );
      },
    );

    this.routes.get(
      AttachmentsApiPath.$ATTACHMENT_ID,
      sessionPlugin,
      async (context) => {
        const row = await service
          .find({
            attachmentId: readId(
              context.req.param("attachmentId"),
              "Attachment not found",
            ),
            documentId: readId(context.req.param("id"), "Document not found"),
            userId: context.get("user").id,
          })
          .catch(mapError);
        const etag = `"${row.sha256}"`;

        // After the access check above: a revoked reader never gets a 304.
        if (matchesEtag(context.req.header("if-none-match"), etag)) {
          return new Response(null, {
            status: 304,
            headers: { ...SECURITY_HEADERS, ETag: etag },
          });
        }

        const stream = await service.read(row).catch(mapError);
        // The type was found by the bytes on upload; a picture of the list
        // is shown inline, everything else only downloads.
        const isInline =
          row.kind === AttachmentKind.IMAGE && isImageType(row.contentType);

        return new Response(stream, {
          status: HttpCode.OK,
          headers: {
            ...SECURITY_HEADERS,
            "Content-Disposition": getContentDisposition({
              isInline,
              name: row.name,
            }),
            "Content-Length": String(row.sizeBytes),
            "Content-Type": isInline
              ? row.contentType
              : "application/octet-stream",
            ETag: etag,
          },
        });
      },
    );

    this.routes.delete(
      AttachmentsApiPath.$ATTACHMENT_ID,
      sessionPlugin,
      async (context) => {
        await service
          .delete({
            attachmentId: readId(
              context.req.param("attachmentId"),
              "Attachment not found",
            ),
            documentId: readId(context.req.param("id"), "Document not found"),
            userId: context.get("user").id,
          })
          .catch(mapError);

        return context.body(null, HttpCode.NO_CONTENT);
      },
    );
  }
}

export { DocumentAttachmentController };
