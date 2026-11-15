import {
  DocumentErrorMessage,
  SpaceLinksApiPath,
  type SpaceLinkJoinResponseDto,
} from "@shared/index";
import { Hono } from "hono";
import { toSpaceHttpError } from "./libs/helpers/helpers";
import { type SpaceService } from "./space.service";
import { HttpCode } from "~/libs/enums/enums";
import { HttpError } from "~/libs/exceptions/exceptions";
import { type SessionPlugin } from "~/libs/plugins/plugins";

type Constructor = {
  sessionPlugin: SessionPlugin;
  spaceService: Pick<SpaceService, "join">;
};

// The shape token.generate() gives: 32 bytes in base64url, 43 characters.
// Anything else names no link and never reaches the database (ADR-0020,
// decision 4).
const SPACE_LINK_TOKEN_PATTERN = /^[\w-]{43}$/;

const readToken = (token: string): string => {
  if (!SPACE_LINK_TOKEN_PATTERN.test(token)) {
    throw new HttpError({
      message: DocumentErrorMessage.SHARE_LINK_NOT_FOUND,
      status: HttpCode.NOT_FOUND,
    });
  }

  return token;
};

// POST /space-links/:token/join (ADR-0020, decision 4): a signed-in user
// opening a space link becomes a member of its space. An unknown or disabled
// token is a 404. The token is never logged.
class SpaceLinkController {
  public routes = new Hono();

  public constructor({ sessionPlugin, spaceService }: Constructor) {
    this.routes.post(
      SpaceLinksApiPath.$TOKEN_JOIN,
      sessionPlugin,
      async (context) => {
        const joined = await spaceService
          .join({
            token: readToken(context.req.param("token")),
            userId: context.get("user").id,
          })
          .catch((error: unknown) => {
            throw toSpaceHttpError(error);
          });

        return context.json(joined satisfies SpaceLinkJoinResponseDto);
      },
    );
  }
}

export { SpaceLinkController };
