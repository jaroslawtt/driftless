import { join } from "node:path";
import { UserAvatarController } from "./user-avatar.controller";
import { UserAvatarService } from "./user-avatar.service";
import { LocalDiskAttachmentStorage } from "~/libs/packages/attachment-storage/attachment-storage";
import { config } from "~/libs/packages/config/config";
import { database } from "~/libs/packages/database/database";
import { sessionPlugin } from "~/packages/auth/auth";
import { userAvatarRepository } from "~/packages/users/users";

// The avatars' own directory (ADR-0024, decision 9). The attachment
// sweeper lists only `<dir>/ab/cd/<key>` (two hexadecimal characters a
// level), so it never sees `avatars/`, and never deletes an avatar for
// having no attachment row.
const AVATARS_DIRECTORY = "avatars";

const avatarStorage = new LocalDiskAttachmentStorage({
  directory: join(config.attachments.dir, AVATARS_DIRECTORY),
});
const userAvatarService = new UserAvatarService({
  database,
  repository: userAvatarRepository,
  storage: avatarStorage,
});
const userAvatarController = new UserAvatarController({
  sessionPlugin,
  userAvatarService,
});

export { AVATARS_DIRECTORY, userAvatarController, userAvatarService };
export { UserAvatarError } from "./libs/exceptions/exceptions";
export { toAvatarHttpError } from "./libs/helpers/helpers";
export { type AvatarUpload, UserAvatarService } from "./user-avatar.service";
