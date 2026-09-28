import { type ShareLinkJoinResponseDto } from "@shared/index";
import { Hono } from "hono";
import { type DocumentSharingService } from "./document-sharing.service";
import { toHttpError } from "./libs/helpers/helpers";
import { ShareLinksApiPath } from "~/libs/enums/enums";
import { type SessionPlugin } from "~/libs/plugins/plugins";

type Constructor = {
  documentSharingService: Pick<DocumentSharingService, "join">;
  sessionPlugin: SessionPlugin;
};

// POST /share-links/:token/join (ADR-0008, decision 3): a signed-in user
// opening a share link becomes a member of its document. An unknown or
// disabled token is a 404. The token is never logged: the server
// application's error log carries no request parameters.
class ShareLinkController {
  public routes = new Hono();

  public constructor({ documentSharingService, sessionPlugin }: Constructor) {
    this.routes.post(
      ShareLinksApiPath.$TOKEN_JOIN,
      sessionPlugin,
      async (context) => {
        const joined = await documentSharingService
          .join({
            token: context.req.param("token"),
            userId: context.get("user").id,
          })
          .catch((error: unknown) => {
            throw toHttpError(error);
          });

        return context.json(joined satisfies ShareLinkJoinResponseDto);
      },
    );
  }
}

export { ShareLinkController };
