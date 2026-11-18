import { UserApiPath } from "@shared/index";
import { Hono } from "hono";
import { z } from "zod";
import { UserAvatarError } from "./libs/exceptions/exceptions";
import { toAvatarHttpError } from "./libs/helpers/helpers";
import { type UserAvatarService } from "./user-avatar.service";
import { HttpCode } from "~/libs/enums/enums";
import { type SessionPlugin } from "~/libs/plugins/plugins";

type Constructor = {
  sessionPlugin: SessionPlugin;
  userAvatarService: Pick<UserAvatarService, "find" | "read">;
};

// The ETag is the content hash in quotes; `If-None-Match` may list several,
// weak or not, or `*`.
const matchesEtag = (header: string | undefined, etag: string): boolean =>
  header !== undefined &&
  header
    .split(",")
    .map((part) => part.trim().replace(/^W\//, ""))
    .some((part) => part === "*" || part === etag);

// As an attachment's (ADR-0022, decision 7): never run as a page, never
// sniffed, kept only by the browser and checked again on every use.
const SECURITY_HEADERS = {
  "Cache-Control": "private, no-cache",
  "Content-Security-Policy": "default-src 'none'; sandbox",
  "X-Content-Type-Options": "nosniff",
} as const;

// GET /users/:id/avatar (ADR-0024, decision 9): the picture, behind the
// session. A malformed id, the avatar of someone who shares no document or
// space with the caller now (ticket account/08) and a user with no avatar
// are one 404, which the interface answers with initials.
class UserAvatarController {
  public routes = new Hono();

  public constructor({ sessionPlugin, userAvatarService }: Constructor) {
    this.routes.get(UserApiPath.AVATAR, sessionPlugin, async (context) => {
      const userId = context.req.param("id");

      if (!z.guid().safeParse(userId).success) {
        toAvatarHttpError(new UserAvatarError("not-found"));
      }

      const row = await userAvatarService
        .find({ userId, viewerId: context.get("user").id })
        .catch(toAvatarHttpError);
      const etag = `"${row.sha256}"`;

      // After the access check above.
      if (matchesEtag(context.req.header("if-none-match"), etag)) {
        return new Response(null, {
          status: 304,
          headers: { ...SECURITY_HEADERS, ETag: etag },
        });
      }

      const stream = await userAvatarService.read(row).catch(toAvatarHttpError);

      return new Response(stream, {
        status: HttpCode.OK,
        headers: {
          ...SECURITY_HEADERS,
          "Content-Length": String(row.sizeBytes),
          "Content-Type": row.contentType,
          ETag: etag,
        },
      });
    });
  }
}

export { UserAvatarController };
