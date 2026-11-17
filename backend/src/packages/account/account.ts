import { AccountController } from "./account.controller";
import { AccountService } from "./account.service";
import { database } from "~/libs/packages/database/database";
import { encrypt } from "~/libs/packages/encrypt/encrypt";
import { mailer } from "~/libs/packages/mailer/mailer";
import { sessionPlugin } from "~/packages/auth/auth";
import { passwordResetService } from "~/packages/password-reset/password-reset";
import { sessionService } from "~/packages/sessions/sessions";
import { userRepository } from "~/packages/users/users";

const accountService = new AccountService({
  database,
  encrypt,
  mailer,
  passwordResetService,
  sessionService,
  userRepository,
});
const accountController = new AccountController({
  accountService,
  sessionPlugin,
});

export { accountController };
