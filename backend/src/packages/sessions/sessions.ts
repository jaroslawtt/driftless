import { SessionRepository } from "./session.repository";
import { SessionService } from "./session.service";
import { database } from "~/libs/packages/database/database";
import { token } from "~/libs/packages/token/token";

const sessionRepository = new SessionRepository(database.client);
const sessionService = new SessionService({ sessionRepository, token });

export { sessionService };
export { SessionEntity } from "./session.entity";
export {
  CurrentSessionError,
  SessionNotFoundError,
} from "./libs/exceptions/exceptions";
export {
  type CreatedSession,
  type SessionService,
  type UserSession,
} from "./session.service";
export { type ISessionRevocationListener } from "./libs/interfaces/interfaces";
export { type SessionObject } from "./libs/types/types";
