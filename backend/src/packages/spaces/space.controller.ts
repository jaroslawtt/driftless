import {
  SpaceRule,
  SpacesApiPath,
  spaceCreateValidationSchema,
  spaceFolderCreateValidationSchema,
  spaceFolderRenameValidationSchema,
  type SpaceDto,
  type SpaceFolderDto,
  type SpaceListResponseDto,
  type SpaceMemberResponseDto,
  spaceRenameValidationSchema,
  spaceRoleUpdateValidationSchema,
  type SpaceSharingResponseDto,
  type SpaceShareLinkResponseDto,
} from "@shared/index";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { SpaceError } from "./libs/exceptions/exceptions";
import { toSpaceHttpError } from "./libs/helpers/helpers";
import { type SpaceService } from "./space.service";
import { HttpCode } from "~/libs/enums/enums";
import { HttpError } from "~/libs/exceptions/exceptions";
import { type SessionPlugin } from "~/libs/plugins/plugins";

type Constructor = {
  sessionPlugin: SessionPlugin;
  spaceService: Pick<
    SpaceService,
    | "create"
    | "createFolder"
    | "delete"
    | "deleteFolder"
    | "deleteLink"
    | "deleteMember"
    | "findSharing"
    | "list"
    | "regenerateLink"
    | "rename"
    | "renameFolder"
    | "setLink"
    | "updateMember"
  >;
};

const INVALID_PAYLOAD = "Invalid space payload";

// A malformed id cannot name a space or a folder: it is the same 404 as a
// missing one.
const readId = (
  value: string,
  kind: "folder-not-found" | "member-not-found" | "not-found",
): string => {
  if (!z.guid().safeParse(value).success) {
    throw toSpaceHttpError(new SpaceError(kind));
  }

  return value.toLowerCase();
};

const invalid = (context: Context): Response =>
  context.json({ message: INVALID_PAYLOAD }, HttpCode.UNPROCESSABLE_ENTITY);

class SpaceController {
  public routes = new Hono();

  public constructor({ sessionPlugin, spaceService: service }: Constructor) {
    // Bodies are one name: a larger one is refused before it is read.
    const limit = bodyLimit({
      maxSize: SpaceRule.REQUEST_BODY_MAX_BYTES,
      onError: () => {
        throw new HttpError({
          message: INVALID_PAYLOAD,
          status: HttpCode.CONTENT_TOO_LARGE,
        });
      },
    });

    // `{ role }` bodies: a larger one is refused before it is read.
    const roleLimit = bodyLimit({
      maxSize: SpaceRule.ROLE_BODY_MAX_BYTES,
      onError: () => {
        throw new HttpError({
          message: INVALID_PAYLOAD,
          status: HttpCode.CONTENT_TOO_LARGE,
        });
      },
    });

    this.routes.get(SpacesApiPath.ROOT, sessionPlugin, async (context) => {
      return context.json(
        (await service.list(
          context.get("user").id,
        )) satisfies SpaceListResponseDto,
      );
    });

    this.routes.post(
      SpacesApiPath.ROOT,
      sessionPlugin,
      limit,
      async (context) => {
        const payload = spaceCreateValidationSchema.safeParse(
          await context.req.json().catch(() => null),
        );

        if (!payload.success) {
          return invalid(context);
        }

        const space = await service
          .create({ name: payload.data.name, ownerId: context.get("user").id })
          .catch((error: unknown) => {
            throw toSpaceHttpError(error);
          });

        return context.json(space satisfies SpaceDto, HttpCode.CREATED);
      },
    );

    this.routes.patch(
      SpacesApiPath.$ID,
      sessionPlugin,
      limit,
      async (context) => {
        const id = readId(context.req.param("id"), "not-found");
        const payload = spaceRenameValidationSchema.safeParse(
          await context.req.json().catch(() => null),
        );

        if (!payload.success) {
          return invalid(context);
        }

        const space = await service
          .rename({
            id,
            name: payload.data.name,
            ownerId: context.get("user").id,
          })
          .catch((error: unknown) => {
            throw toSpaceHttpError(error);
          });

        return context.json(space satisfies SpaceDto);
      },
    );

    this.routes.delete(SpacesApiPath.$ID, sessionPlugin, async (context) => {
      await service
        .delete({
          id: readId(context.req.param("id"), "not-found"),
          ownerId: context.get("user").id,
        })
        .catch((error: unknown) => {
          throw toSpaceHttpError(error);
        });

      return context.body(null, HttpCode.NO_CONTENT);
    });

    this.routes.post(
      SpacesApiPath.$ID_FOLDERS,
      sessionPlugin,
      limit,
      async (context) => {
        const spaceId = readId(context.req.param("id"), "not-found");
        const payload = spaceFolderCreateValidationSchema.safeParse(
          await context.req.json().catch(() => null),
        );

        if (!payload.success) {
          return invalid(context);
        }

        const folder = await service
          .createFolder({
            name: payload.data.name,
            ownerId: context.get("user").id,
            spaceId,
          })
          .catch((error: unknown) => {
            throw toSpaceHttpError(error);
          });

        return context.json(folder satisfies SpaceFolderDto, HttpCode.CREATED);
      },
    );

    this.routes.patch(
      SpacesApiPath.$ID_FOLDERS_$FOLDER_ID,
      sessionPlugin,
      limit,
      async (context) => {
        const spaceId = readId(context.req.param("id"), "not-found");
        const folderId = readId(
          context.req.param("folderId"),
          "folder-not-found",
        );
        const payload = spaceFolderRenameValidationSchema.safeParse(
          await context.req.json().catch(() => null),
        );

        if (!payload.success) {
          return invalid(context);
        }

        const folder = await service
          .renameFolder({
            folderId,
            name: payload.data.name,
            ownerId: context.get("user").id,
            spaceId,
          })
          .catch((error: unknown) => {
            throw toSpaceHttpError(error);
          });

        return context.json(folder satisfies SpaceFolderDto);
      },
    );

    this.routes.delete(
      SpacesApiPath.$ID_FOLDERS_$FOLDER_ID,
      sessionPlugin,
      async (context) => {
        await service
          .deleteFolder({
            folderId: readId(context.req.param("folderId"), "folder-not-found"),
            ownerId: context.get("user").id,
            spaceId: readId(context.req.param("id"), "not-found"),
          })
          .catch((error: unknown) => {
            throw toSpaceHttpError(error);
          });

        return context.body(null, HttpCode.NO_CONTENT);
      },
    );

    // The owner's routes for the space's access (ADR-0020, decision 4): a
    // user with no access gets 404, a member 403.
    this.routes.get(
      SpacesApiPath.$ID_SHARING,
      sessionPlugin,
      async (context) => {
        const sharing = await service
          .findSharing({
            spaceId: readId(context.req.param("id"), "not-found"),
            userId: context.get("user").id,
          })
          .catch((error: unknown) => {
            throw toSpaceHttpError(error);
          });

        return context.json(sharing satisfies SpaceSharingResponseDto);
      },
    );

    this.routes.put(
      SpacesApiPath.$ID_SHARE_LINK,
      sessionPlugin,
      roleLimit,
      async (context) => {
        const spaceId = readId(context.req.param("id"), "not-found");
        const payload = spaceRoleUpdateValidationSchema.safeParse(
          await context.req.json().catch(() => null),
        );

        if (!payload.success) {
          return invalid(context);
        }

        const link = await service
          .setLink({
            role: payload.data.role,
            spaceId,
            userId: context.get("user").id,
          })
          .catch((error: unknown) => {
            throw toSpaceHttpError(error);
          });

        return context.json(link satisfies SpaceShareLinkResponseDto);
      },
    );

    this.routes.post(
      SpacesApiPath.$ID_SHARE_LINK_REGENERATE,
      sessionPlugin,
      async (context) => {
        const link = await service
          .regenerateLink({
            spaceId: readId(context.req.param("id"), "not-found"),
            userId: context.get("user").id,
          })
          .catch((error: unknown) => {
            throw toSpaceHttpError(error);
          });

        return context.json(link satisfies SpaceShareLinkResponseDto);
      },
    );

    this.routes.delete(
      SpacesApiPath.$ID_SHARE_LINK,
      sessionPlugin,
      async (context) => {
        await service
          .deleteLink({
            spaceId: readId(context.req.param("id"), "not-found"),
            userId: context.get("user").id,
          })
          .catch((error: unknown) => {
            throw toSpaceHttpError(error);
          });

        return context.body(null, HttpCode.NO_CONTENT);
      },
    );

    this.routes.patch(
      SpacesApiPath.$ID_MEMBERS_$USER_ID,
      sessionPlugin,
      roleLimit,
      async (context) => {
        const spaceId = readId(context.req.param("id"), "not-found");
        const payload = spaceRoleUpdateValidationSchema.safeParse(
          await context.req.json().catch(() => null),
        );

        if (!payload.success) {
          return invalid(context);
        }

        const member = await service
          .updateMember({
            memberId: context.req.param("userId"),
            role: payload.data.role,
            spaceId,
            userId: context.get("user").id,
          })
          .catch((error: unknown) => {
            throw toSpaceHttpError(error);
          });

        return context.json(member satisfies SpaceMemberResponseDto);
      },
    );

    this.routes.delete(
      SpacesApiPath.$ID_MEMBERS_$USER_ID,
      sessionPlugin,
      async (context) => {
        await service
          .deleteMember({
            memberId: context.req.param("userId"),
            spaceId: readId(context.req.param("id"), "not-found"),
            userId: context.get("user").id,
          })
          .catch((error: unknown) => {
            throw toSpaceHttpError(error);
          });

        return context.body(null, HttpCode.NO_CONTENT);
      },
    );
  }
}

export { SpaceController };
