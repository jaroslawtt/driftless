import { PasswordResetRepository } from "./password-reset.repository";
import { PasswordResetService } from "./password-reset.service";
import { config } from "~/libs/packages/config/config";
import { database } from "~/libs/packages/database/database";
import { encrypt } from "~/libs/packages/encrypt/encrypt";
import { mailer } from "~/libs/packages/mailer/mailer";
import { token } from "~/libs/packages/token/token";
import { sessionService } from "~/packages/sessions/sessions";
import { userRepository } from "~/packages/users/users";

const passwordResetService = new PasswordResetService({
  database,
  encrypt,
  frontendOrigin: config.collaboration.frontendOrigin,
  mailer,
  passwordResetRepository: new PasswordResetRepository(database.client),
  sessionService,
  token,
  userRepository,
});

export { passwordResetService };
export { InvalidResetTokenError } from "./libs/exceptions/exceptions";
export { getPasswordChangedMail } from "./libs/helpers/helpers";
export { type PasswordResetService } from "./password-reset.service";
