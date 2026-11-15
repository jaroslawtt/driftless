import { z } from "zod";
import { spaceName } from "./space-name.validation-schema";

const spaceCreate = z.strictObject({ name: spaceName });
const spaceRename = z.strictObject({ name: spaceName });
const spaceFolderCreate = z.strictObject({ name: spaceName });
const spaceFolderRename = z.strictObject({ name: spaceName });

export { spaceCreate, spaceFolderCreate, spaceFolderRename, spaceRename };
