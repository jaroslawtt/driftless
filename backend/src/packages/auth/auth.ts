import { AuthController } from "./auth.controller";
import { AuthService } from "./auth.service";
import { database } from "~/libs/packages/database/database";
import { encrypt } from "~/libs/packages/encrypt/encrypt";
import { sessionService } from "~/packages/sessions/sessions";
import { userRepository } from "~/packages/users/users";

const authService = new AuthService({
  database,
  encrypt,
  sessionService,
  userRepository,
});
const authController = new AuthController({ authService });

export { authController };
