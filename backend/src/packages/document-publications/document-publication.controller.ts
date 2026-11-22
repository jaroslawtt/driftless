import {
  DocumentErrorMessage,
  DocumentPublicationApiPath,
  DocumentPublicationMessage,
  documentPublicationRequestValidationSchema,
  DocumentPublicationRule,
  type DocumentPublicationResponseDto,
} from "@shared/index";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { type DocumentPublicationService } from "./document-publication.service";
import { toPublicationHttpError } from "./libs/helpers/helpers";
import { HttpCode } from "~/libs/enums/enums";
import { HttpError } from "~/libs/exceptions/exceptions";
import { type SessionPlugin } from "~/libs/plugins/plugins";

type Constructor = {
  documentPublicationService: Pick<
    DocumentPublicationService,
    "find" | "publish" | "unpublish"
  >;
  // Web publishing is on (ADR-0029, decision 15). Off: every route answers
  // 404 before the session is read.
  isEnabled?: boolean;
  sessionPlugin: SessionPlugin;
};

const limitBody = bodyLimit({
  maxSize: DocumentPublicationRule.REQUEST_BODY_MAX_BYTES,
  onError: () => {
    throw new HttpError({
      message: DocumentPublicationMessage.INVALID_PAYLOAD,
      status: HttpCode.CONTENT_TOO_LARGE,
    });
  },
});

const documentIdSchema = z.guid();

// A malformed id names no document: the one 404 of a missing one.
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

const rethrow = (error: unknown): never => {
  throw toPublicationHttpError(error);
};

// The owner's routes over a document's web publication, mounted under
// ApiPath.DOCUMENTS (ADR-0029, decisions 1-3, 9 and 15). Order of refusals:
// the switch (404), 401, 413/422, 404, 403, 404 of Trash, 429.
class DocumentPublicationController {
  public routes = new Hono();

  public constructor({
    documentPublicationService,
    isEnabled = false,
    sessionPlugin,
  }: Constructor) {
    const path = DocumentPublicationApiPath.$ID_PUBLICATION;

    if (!isEnabled) {
      const notFound = (): never => {
        throw new HttpError({
          message: DocumentPublicationMessage.NOT_FOUND,
          status: HttpCode.NOT_FOUND,
        });
      };

      this.routes.get(path, notFound);
      this.routes.put(path, notFound);
      this.routes.delete(path, notFound);

      return;
    }

    this.routes.get(path, sessionPlugin, async (context) => {
      const publication = await documentPublicationService
        .find({
          documentId: readDocumentId(context.req.param("id")),
          userId: context.get("user").id,
        })
        .catch(rethrow);

      return context.json({
        publication,
      } satisfies DocumentPublicationResponseDto);
    });

    this.routes.put(path, sessionPlugin, limitBody, async (context) => {
      const documentId = readDocumentId(context.req.param("id"));
      const text = await context.req.text().catch(() => null);
      let payload: unknown = null;

      if (text !== null) {
        try {
          payload = text === "" ? {} : JSON.parse(text);
        } catch {
          payload = null;
        }
      }

      if (
        !documentPublicationRequestValidationSchema.safeParse(payload).success
      ) {
        throw new HttpError({
          message: DocumentPublicationMessage.INVALID_PAYLOAD,
          status: HttpCode.UNPROCESSABLE_ENTITY,
        });
      }

      const { created, publication } = await documentPublicationService
        .publish({ documentId, userId: context.get("user").id })
        .catch(rethrow);

      return context.json(
        { publication } satisfies DocumentPublicationResponseDto,
        created ? HttpCode.CREATED : HttpCode.OK,
      );
    });

    this.routes.delete(path, sessionPlugin, async (context) => {
      await documentPublicationService
        .unpublish({
          documentId: readDocumentId(context.req.param("id")),
          userId: context.get("user").id,
        })
        .catch(rethrow);

      return context.body(null, HttpCode.NO_CONTENT);
    });
  }
}

export { DocumentPublicationController };
