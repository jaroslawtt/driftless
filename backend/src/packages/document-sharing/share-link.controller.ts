import {
  DocumentErrorMessage,
  type ShareLinkJoinResponseDto,
} from "@shared/index";
import { Hono } from "hono";
import { type DocumentSharingService } from "./document-sharing.service";
import { toHttpError } from "./libs/helpers/helpers";
import { HttpCode, ShareLinksApiPath } from "~/libs/enums/enums";
import { HttpError } from "~/libs/exceptions/exceptions";
import { type SessionPlugin } from "~/libs/plugins/plugins";

type Constructor = {
  documentSharingService: Pick<DocumentSharingService, "join">;
  sessionPlugin: SessionPlugin;
};

// The shape token.generate() gives: 32 bytes in base64url, 43 characters.
// Anything else names no link and never reaches the database, where a NUL
// byte (`%00`) would fail the query with a 500 instead of a 404.
const SHARE_LINK_TOKEN_PATTERN = /^[\w-]{43}$/;

const readToken = (token: string): string => {
  if (!SHARE_LINK_TOKEN_PATTERN.test(token)) {
    throw new HttpError({
      message: DocumentErrorMessage.SHARE_LINK_NOT_FOUND,
      status: HttpCode.NOT_FOUND,
    });
  }

  return token;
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
            token: readToken(context.req.param("token")),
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
