import { AccountController } from "./account.controller";
import { AccountRepository } from "./account.repository";
import { AccountService } from "./account.service";
import { config } from "~/libs/packages/config/config";
import { database } from "~/libs/packages/database/database";
import { encrypt } from "~/libs/packages/encrypt/encrypt";
import { mailer } from "~/libs/packages/mailer/mailer";
import { sessionPlugin } from "~/packages/auth/auth";
import { documentPublicationService } from "~/packages/document-publications/document-publications";
import {
  DocumentRepository,
  documentService,
} from "~/packages/documents/documents";
import {
  identityRepository,
  oidcClient,
  pendingLinkStore,
} from "~/packages/google-sign-in/google-sign-in";
import { passwordResetService } from "~/packages/password-reset/password-reset";
import { sessionService } from "~/packages/sessions/sessions";
import { userAvatarService } from "~/packages/user-avatars/user-avatars";
import { userRepository } from "~/packages/users/users";

const accountService = new AccountService({
  accountRepository: new AccountRepository(database.client),
  database,
  documentRepository: new DocumentRepository(database.client),
  documentService,
  encrypt,
  google:
    config.google === null
      ? undefined
      : { identityRepository, oidcClient, pendingLinkStore },
  mailer,
  passwordResetService,
  sessionService,
  userAvatarService,
  userRepository,
});
const accountController = new AccountController({
  accountService,
  isGoogleEnabled: config.google !== null,
  isWebPublishingEnabled: config.webPublishing.enabled,
  publications: documentPublicationService,
  sessionPlugin,
});

export { accountController };
