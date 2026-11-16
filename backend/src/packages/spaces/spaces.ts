import { SpaceAccessRepository } from "./space-access.repository";
import { SpaceAccessService } from "./space-access.service";
import { SpaceLinkController } from "./space-link.controller";
import { SpaceController } from "./space.controller";
import { SpaceRepository } from "./space.repository";
import { SpaceService } from "./space.service";
import { database } from "~/libs/packages/database/database";
import { token } from "~/libs/packages/token/token";
import { sessionPlugin } from "~/packages/auth/auth";

const spaceRepository = new SpaceRepository(database.client);
const spaceAccessService = new SpaceAccessService({
  spaceAccessRepository: new SpaceAccessRepository(database.client),
});
const spaceService = new SpaceService({
  database,
  spaceAccessService,
  spaceRepository,
  token,
});
const spaceController = new SpaceController({ sessionPlugin, spaceService });
// Mounted under ApiPath.SPACE_LINKS.
const spaceLinkController = new SpaceLinkController({
  sessionPlugin,
  spaceService,
});

export {
  spaceAccessService,
  spaceController,
  spaceLinkController,
  spaceRepository,
  spaceService,
};
export { SpaceError } from "./libs/exceptions/exceptions";
export { toSpaceHttpError } from "./libs/helpers/helpers";
export { type SpaceAccessService } from "./space-access.service";
export { type SpaceRepository } from "./space.repository";
export {
  type ISpaceAccessGrantListener,
  type SpaceAccessGrant,
} from "./libs/interfaces/interfaces";
