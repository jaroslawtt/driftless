import { CollaborationApiPath, DocumentErrorMessage } from "@shared/index";
import { type Server } from "bun";
import { Hono } from "hono";
import { z } from "zod";
import { type CollaborationService } from "./collaboration.service";
import { CollaborationErrorMessage } from "./libs/enums/enums";
import { type CollaborationConnectionData } from "./libs/types/types";
import { HttpCode } from "~/libs/enums/enums";
import { HttpError } from "~/libs/exceptions/exceptions";

type Constructor = {
  collaborationService: Pick<CollaborationService, "admit">;
  // Whether the path's protocol exists (the room registry's protocols).
  hasProtocol: (name: string) => boolean;
  // False once the process is stopping (the room registry's shutDown).
  isAccepting: () => boolean;
};

type UpgradeServer = Pick<Server<CollaborationConnectionData>, "upgrade">;

const documentIdSchema = z.guid();

// Bun hands its server to `fetch` as the second argument, and Hono passes
// that on as `context.env`. Under `app.request()` in a test there is none.
const isUpgradeServer = (value: unknown): value is UpgradeServer => {
  return (
    typeof value === "object" &&
    value !== null &&
    "upgrade" in value &&
    typeof value.upgrade === "function"
  );
};

const REFUSALS = {
  "forbidden-origin": {
    message: CollaborationErrorMessage.FORBIDDEN_ORIGIN,
    status: HttpCode.FORBIDDEN,
  },
  "invalid-ticket": {
    message: CollaborationErrorMessage.INVALID_TICKET,
    status: HttpCode.UNAUTHORIZED,
  },
  "not-found": {
    message: DocumentErrorMessage.NOT_FOUND,
    status: HttpCode.NOT_FOUND,
  },
} as const;

// GET /collaboration/:protocol/:documentId?ticket=… (ADR-0010, decisions 2
// and 3). The route checks the request itself and calls Bun's
// `server.upgrade` with typed connection data: hono/bun's upgradeWebSocket
// (hono 4.12.27, adapter/bun/websocket.js) passes neither response headers
// nor its own data type, and keeps the handlers in `ws.data.events`. Every
// refusal is an HTTP answer before the upgrade: 403 for a foreign Origin,
// 401 for a ticket that admits to nothing, 404 for an unknown protocol, a
// malformed id or no access.
class CollaborationController {
  public routes = new Hono();

  public constructor({
    collaborationService,
    hasProtocol,
    isAccepting,
  }: Constructor) {
    this.routes.get(
      CollaborationApiPath.$PROTOCOL_$DOCUMENT_ID,
      async (context) => {
        if (!isAccepting()) {
          throw new HttpError({
            message: CollaborationErrorMessage.SHUTTING_DOWN,
            status: HttpCode.SERVICE_UNAVAILABLE,
          });
        }

        const protocol = context.req.param("protocol");
        const documentId = documentIdSchema.safeParse(
          context.req.param("documentId"),
        );

        if (!hasProtocol(protocol) || !documentId.success) {
          throw new HttpError(REFUSALS["not-found"]);
        }

        const admission = await collaborationService.admit({
          documentId: documentId.data,
          origin: context.req.header("origin") ?? null,
          protocol,
          ticket: context.req.query("ticket") ?? null,
        });

        if (admission.status === "refused") {
          throw new HttpError(REFUSALS[admission.reason]);
        }

        const server: unknown = context.env;

        if (
          !isUpgradeServer(server) ||
          !server.upgrade(context.req.raw, { data: admission.data })
        ) {
          throw new HttpError({
            message: CollaborationErrorMessage.UPGRADE_REQUIRED,
            status: HttpCode.UPGRADE_REQUIRED,
          });
        }

        // Bun ignores the response of an upgraded request; Hono needs one.
        return new Response(null);
      },
    );
  }
}

export { CollaborationController };
