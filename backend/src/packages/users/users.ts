import { UserRepository } from "./user.repository";
import { database } from "~/libs/packages/database/database";

const userRepository = new UserRepository(database.client);

export { userRepository };
export { UserEntity } from "./user.entity";
export { type UserNewObject, type UserObject } from "./libs/types/types";
