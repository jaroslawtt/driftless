import { SpaceController } from "./space.controller";
import { SpaceRepository } from "./space.repository";
import { SpaceService } from "./space.service";
import { database } from "~/libs/packages/database/database";
import { sessionPlugin } from "~/packages/auth/auth";

const spaceRepository = new SpaceRepository(database.client);
const spaceService = new SpaceService({ database, spaceRepository });
const spaceController = new SpaceController({ sessionPlugin, spaceService });

export { spaceController, spaceRepository, spaceService };
export { SpaceError } from "./libs/exceptions/exceptions";
export { toSpaceHttpError } from "./libs/helpers/helpers";
export { type SpaceRepository } from "./space.repository";
