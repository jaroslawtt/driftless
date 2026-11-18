import { AuthController } from "./auth.controller";
import { AuthService } from "./auth.service";
import { database } from "~/libs/packages/database/database";
import { encrypt } from "~/libs/packages/encrypt/encrypt";
import { createSessionPlugin } from "~/libs/plugins/plugins";
import { passwordResetService } from "~/packages/password-reset/password-reset";
import { sessionService } from "~/packages/sessions/sessions";
import { userAvatarRepository, userRepository } from "~/packages/users/users";

const authService = new AuthService({
  database,
  encrypt,
  sessionService,
  userRepository,
});
// Routes of any domain that need a signed-in user put it before their handler.
const sessionPlugin = createSessionPlugin({
  authenticate: (token) => authService.authenticate(token),
  touchSession: (sessionId) => sessionService.touch(sessionId),
});
const authController = new AuthController({
  authService,
  passwordResetService,
  sessionPlugin,
  userAvatarRepository,
});

export { authController, sessionPlugin };
