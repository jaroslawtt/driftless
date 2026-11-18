import { UserAvatarRepository } from "./user-avatar.repository";
import { UserRepository } from "./user.repository";
import { database } from "~/libs/packages/database/database";

const userRepository = new UserRepository(database.client);
const userAvatarRepository = new UserAvatarRepository(database.client);

export { userAvatarRepository, userRepository };
export { UserEmailTakenError } from "./libs/exceptions/exceptions";
export { normalizeEmail } from "./libs/helpers/helpers";
export {
  type NewUserAvatar,
  UserAvatarRepository,
  type UserAvatarRow,
} from "./user-avatar.repository";
export { UserEntity } from "./user.entity";
export { type UserRepository } from "./user.repository";
export { type UserNewObject, type UserObject } from "./libs/types/types";
