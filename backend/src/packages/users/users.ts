import { UserRepository } from "./user.repository";
import { database } from "~/libs/packages/database/database";

const userRepository = new UserRepository(database.client);

export { userRepository };
export { UserEmailTakenError } from "./libs/exceptions/exceptions";
export { normalizeEmail } from "./libs/helpers/helpers";
export { UserEntity } from "./user.entity";
export { type UserRepository } from "./user.repository";
export { type UserNewObject, type UserObject } from "./libs/types/types";
