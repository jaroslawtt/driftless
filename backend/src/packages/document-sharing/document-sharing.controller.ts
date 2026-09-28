import {
  DocumentErrorMessage,
  type DocumentMemberResponseDto,
  documentRoleUpdateValidationSchema,
  type DocumentSharingResponseDto,
  type ShareLinkResponseDto,
} from "@shared/index";
import { type Context, Hono } from "hono";
import { z } from "zod";
import { type DocumentSharingService } from "./document-sharing.service";
import { toHttpError } from "./libs/helpers/helpers";
import { DocumentsApiPath, HttpCode } from "~/libs/enums/enums";
import { HttpError } from "~/libs/exceptions/exceptions";
import { type SessionPlugin } from "~/libs/plugins/plugins";

type Constructor = {
  documentSharingService: Pick<
    DocumentSharingService,
    | "deleteLink"
    | "deleteMember"
    | "find"
    | "regenerateLink"
    | "setLink"
    | "updateMember"
  >;
  sessionPlugin: SessionPlugin;
};

// A malformed id cannot name a document; it gets the same 404 as a missing
// one instead of a database error.
const documentIdSchema = z.guid();

const readDocumentId = (id: string): string => {
  const result = documentIdSchema.safeParse(id);

  if (!result.success) {
    throw new HttpError({
      message: DocumentErrorMessage.NOT_FOUND,
      status: HttpCode.NOT_FOUND,
    });
  }

  return result.data;
};

// `{ role }`, or a 422 before the service runs.
const readRole = async (context: Context) => {
  const payload: unknown = await context.req.json().catch(() => null);
  const result = documentRoleUpdateValidationSchema.safeParse(payload);

  if (!result.success) {
    throw new HttpError({
      message: DocumentErrorMessage.INVALID_PAYLOAD,
      status: HttpCode.UNPROCESSABLE_ENTITY,
    });
  }

  return result.data.role;
};

const rethrow = (error: unknown): never => {
  throw toHttpError(error);
};

// The owner's routes over a document's share link and members, mounted
// under ApiPath.DOCUMENTS next to DocumentController (ADR-0008). Behind the
// session plugin: without a session every one is a 401.
class DocumentSharingController {
  public routes = new Hono();

  public constructor({ documentSharingService, sessionPlugin }: Constructor) {
    this.routes.get(
      DocumentsApiPath.$ID_SHARING,
      sessionPlugin,
      async (context) => {
        const sharing = await documentSharingService
          .find({
            documentId: readDocumentId(context.req.param("id")),
            userId: context.get("user").id,
          })
          .catch(rethrow);

        return context.json(sharing satisfies DocumentSharingResponseDto);
      },
    );

    this.routes.put(
      DocumentsApiPath.$ID_SHARE_LINK,
      sessionPlugin,
      async (context) => {
        const documentId = readDocumentId(context.req.param("id"));
        const role = await readRole(context);
        const link = await documentSharingService
          .setLink({ documentId, role, userId: context.get("user").id })
          .catch(rethrow);

        return context.json(link satisfies ShareLinkResponseDto);
      },
    );

    this.routes.post(
      DocumentsApiPath.$ID_SHARE_LINK_REGENERATE,
      sessionPlugin,
      async (context) => {
        const link = await documentSharingService
          .regenerateLink({
            documentId: readDocumentId(context.req.param("id")),
            userId: context.get("user").id,
          })
          .catch(rethrow);

        return context.json(link satisfies ShareLinkResponseDto);
      },
    );

    this.routes.delete(
      DocumentsApiPath.$ID_SHARE_LINK,
      sessionPlugin,
      async (context) => {
        await documentSharingService
          .deleteLink({
            documentId: readDocumentId(context.req.param("id")),
            userId: context.get("user").id,
          })
          .catch(rethrow);

        return context.body(null, HttpCode.NO_CONTENT);
      },
    );

    this.routes.patch(
      DocumentsApiPath.$ID_MEMBERS_$USER_ID,
      sessionPlugin,
      async (context) => {
        const documentId = readDocumentId(context.req.param("id"));
        const role = await readRole(context);
        const member = await documentSharingService
          .updateMember({
            documentId,
            memberId: context.req.param("userId"),
            role,
            userId: context.get("user").id,
          })
          .catch(rethrow);

        return context.json(member satisfies DocumentMemberResponseDto);
      },
    );

    this.routes.delete(
      DocumentsApiPath.$ID_MEMBERS_$USER_ID,
      sessionPlugin,
      async (context) => {
        await documentSharingService
          .deleteMember({
            documentId: readDocumentId(context.req.param("id")),
            memberId: context.req.param("userId"),
            userId: context.get("user").id,
          })
          .catch(rethrow);

        return context.body(null, HttpCode.NO_CONTENT);
      },
    );
  }
}

export { DocumentSharingController };
