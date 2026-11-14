import {
  DocumentVersionRestoreErrorCode,
  documentVersionRestoreValidationSchema,
  documentVersionCreateValidationSchema,
  documentVersionDeleteValidationSchema,
  documentVersionListQueryValidationSchema,
  DocumentVersionsApiPath,
} from "@shared/index";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { type DocumentVersionService } from "./document-version.service";
import { DocumentVersionError } from "./libs/exceptions/exceptions";
import { HttpCode } from "~/libs/enums/enums";
import { HttpError } from "~/libs/exceptions/exceptions";
import { type SessionPlugin } from "~/libs/plugins/plugins";
type Constructor = {
  documentVersionService: Pick<
    DocumentVersionService,
    "list" | "find" | "create" | "delete" | "prepareRestore" | "restore"
  >;
  sessionPlugin: SessionPlugin;
};
const readId = (value: string): string => {
  if (!z.guid().safeParse(value).success) {
    throw new HttpError({
      message: "Document not found",
      status: HttpCode.NOT_FOUND,
    });
  }
  return value;
};
const mapError = (error: unknown): never => {
  if (!(error instanceof DocumentVersionError)) throw error;
  const status = {
    "not-found": HttpCode.NOT_FOUND,
    forbidden: HttpCode.FORBIDDEN,
    inactive: HttpCode.CONFLICT,
    "invalid-snapshot": HttpCode.UNPROCESSABLE_ENTITY,
    limit: HttpCode.CONFLICT,
    reserved: HttpCode.CONFLICT,
    disabled: HttpCode.CONFLICT,
    incompatible: HttpCode.UNPROCESSABLE_ENTITY,
    "operation-conflict": HttpCode.CONFLICT,
    stale: HttpCode.CONFLICT,
  }[error.code];
  throw new HttpError({ message: error.message, status, cause: error });
};
// Restore refusals carry a machine-readable `code` next to the message, so a
// client tells "look at the document again" from "update" from "disabled".
const RESTORE_CODES = {
  disabled: DocumentVersionRestoreErrorCode.DISABLED,
  inactive: DocumentVersionRestoreErrorCode.INACTIVE,
  incompatible: DocumentVersionRestoreErrorCode.INCOMPATIBLE,
  limit: DocumentVersionRestoreErrorCode.LIMIT,
  "operation-conflict": DocumentVersionRestoreErrorCode.OPERATION_CONFLICT,
  stale: DocumentVersionRestoreErrorCode.STALE,
} as const;
const respondRestoreError = (
  context: Context,
  error: unknown,
): Response => {
  if (!(error instanceof DocumentVersionError)) throw error;
  const code = (
    RESTORE_CODES as Partial<Record<DocumentVersionError["code"], string>>
  )[error.code];
  if (code === undefined) return mapError(error);
  const status =
    error.code === "incompatible"
      ? HttpCode.UNPROCESSABLE_ENTITY
      : HttpCode.CONFLICT;
  return context.json({ code, message: error.message }, status);
};
class DocumentVersionController {
  public routes = new Hono();
  public constructor({
    documentVersionService: service,
    sessionPlugin,
  }: Constructor) {
    const limit = bodyLimit({
      maxSize: 4096,
      onError: () => {
        throw new HttpError({
          message: "Invalid history payload",
          status: HttpCode.CONTENT_TOO_LARGE,
        });
      },
    });
    this.routes.get(
      DocumentVersionsApiPath.ROOT,
      sessionPlugin,
      async (context) => {
        const queries = context.req.queries();
        const query = documentVersionListQueryValidationSchema.safeParse(
          context.req.query(),
        );
        if (
          !query.success ||
          Object.values(queries).some((values) => values.length > 1)
        ) {
          return context.json(
            { message: "Invalid history query" },
            HttpCode.UNPROCESSABLE_ENTITY,
          );
        }
        return context.json(
          await service
            .list({
              ...query.data,
              documentId: readId(context.req.param("id")),
              userId: context.get("user").id,
            })
            .catch(mapError),
        );
      },
    );
    this.routes.post(
      DocumentVersionsApiPath.RESTORE_PREPARATION,
      sessionPlugin,
      limit,
      async (context) => {
        try {
          return context.json(
            await service.prepareRestore({
              documentId: readId(context.req.param("id")),
              userId: context.get("user").id,
            }),
          );
        } catch (error: unknown) {
          return respondRestoreError(context, error);
        }
      },
    );
    this.routes.post(
      DocumentVersionsApiPath.$VERSION_ID_RESTORE,
      sessionPlugin,
      limit,
      async (context) => {
        const payload = documentVersionRestoreValidationSchema.safeParse(
          await context.req.json().catch(() => null),
        );
        if (!payload.success)
          return context.json(
            { message: "Invalid history payload" },
            HttpCode.UNPROCESSABLE_ENTITY,
          );
        try {
          return context.json(
            await service.restore({
              documentId: readId(context.req.param("id")),
              versionId: readId(context.req.param("versionId")),
              userId: context.get("user").id,
              payload: payload.data,
            }),
          );
        } catch (error: unknown) {
          return respondRestoreError(context, error);
        }
      },
    );
    this.routes.get(
      DocumentVersionsApiPath.$VERSION_ID,
      sessionPlugin,
      async (context) => {
        return context.json(
          await service
            .find({
              documentId: readId(context.req.param("id")),
              versionId: readId(context.req.param("versionId")),
              userId: context.get("user").id,
            })
            .catch(mapError),
        );
      },
    );
    this.routes.post(
      DocumentVersionsApiPath.ROOT,
      sessionPlugin,
      limit,
      async (context) => {
        const payload = documentVersionCreateValidationSchema.safeParse(
          await context.req.json().catch(() => null),
        );
        if (!payload.success)
          return context.json(
            { message: "Invalid history payload" },
            HttpCode.UNPROCESSABLE_ENTITY,
          );
        return context.json(
          await service
            .create({
              documentId: readId(context.req.param("id")),
              userId: context.get("user").id,
              payload: payload.data,
            })
            .catch(mapError),
          HttpCode.CREATED,
        );
      },
    );
    this.routes.delete(
      DocumentVersionsApiPath.$VERSION_ID,
      sessionPlugin,
      limit,
      async (context) => {
        const payload = documentVersionDeleteValidationSchema.safeParse(
          await context.req.json().catch(() => null),
        );
        if (!payload.success)
          return context.json(
            { message: "Explicit history deletion confirmation required" },
            HttpCode.UNPROCESSABLE_ENTITY,
          );
        await service
          .delete({
            documentId: readId(context.req.param("id")),
            versionId: readId(context.req.param("versionId")),
            userId: context.get("user").id,
            payload: payload.data,
          })
          .catch(mapError);
        return context.body(null, HttpCode.NO_CONTENT);
      },
    );
  }
}
export { DocumentVersionController };
