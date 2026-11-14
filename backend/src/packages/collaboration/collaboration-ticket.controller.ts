import {
  type CollaborationTicketResponseDto,
  collaborationTicketRequestValidationSchema,
  DocumentErrorMessage,
} from "@shared/index";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { type CollaborationService } from "./collaboration.service";
import { CollaborationTicketRefusedError } from "./libs/exceptions/exceptions";
import { DocumentsApiPath, HttpCode } from "~/libs/enums/enums";
import { HttpError } from "~/libs/exceptions/exceptions";
import { type SessionPlugin } from "~/libs/plugins/plugins";
import { DocumentNotFoundError } from "~/packages/documents/documents";

type Constructor = {
  collaborationService: Pick<CollaborationService, "issueTicket">;
  sessionPlugin: SessionPlugin;
};

// `{ "schemaVersion": "…" }` takes well under a hundred bytes; a larger
// body is refused before it is read.
const BODY_MAX_BYTES = 1024;

const documentIdSchema = z.guid();

const notFound = (cause?: unknown): HttpError => {
  return new HttpError({
    cause,
    message: DocumentErrorMessage.NOT_FOUND,
    status: HttpCode.NOT_FOUND,
  });
};

// POST /documents/:id/collaboration-ticket (ADR-0010, decision 3), mounted
// under ApiPath.DOCUMENTS next to the documents controller. Behind the
// session plugin: the frontend's server action calls it with the session,
// and the ticket is bound to that session.
class CollaborationTicketController {
  public routes = new Hono();

  public constructor({ collaborationService, sessionPlugin }: Constructor) {
    const limitBody = bodyLimit({
      maxSize: BODY_MAX_BYTES,
      onError: () => {
        throw new HttpError({
          message: DocumentErrorMessage.INVALID_PAYLOAD,
          status: HttpCode.CONTENT_TOO_LARGE,
        });
      },
    });

    this.routes.post(
      DocumentsApiPath.$ID_COLLABORATION_TICKET,
      sessionPlugin,
      limitBody,
      async (context) => {
        const id = documentIdSchema.safeParse(context.req.param("id"));

        if (!id.success) {
          throw notFound();
        }

        const payload: unknown = await context.req.json().catch(() => null);
        const result =
          collaborationTicketRequestValidationSchema.safeParse(payload);

        if (!result.success) {
          throw new HttpError({
            message: DocumentErrorMessage.INVALID_PAYLOAD,
            status: HttpCode.UNPROCESSABLE_ENTITY,
          });
        }

        const ticket = await collaborationService
          .issueTicket({
            documentId: id.data,
            expectedGeneration: result.data.expectedGeneration,
            protocolVersion: result.data.protocolVersion,
            schemaVersion: result.data.schemaVersion,
            sessionToken: context.get("sessionToken"),
            userId: context.get("user").id,
            userName: context.get("user").fullName,
          })
          .catch((error: unknown) => {
            if (error instanceof CollaborationTicketRefusedError) {
              return error;
            }

            throw error instanceof DocumentNotFoundError
              ? notFound(error)
              : error;
          });

        if (ticket instanceof CollaborationTicketRefusedError) {
          return context.json(
            { code: ticket.code, message: ticket.message },
            ticket.code === "client-update-required"
              ? HttpCode.UPGRADE_REQUIRED
              : HttpCode.CONFLICT,
          );
        }

        return context.json(ticket satisfies CollaborationTicketResponseDto);
      },
    );
  }
}

export { CollaborationTicketController };
