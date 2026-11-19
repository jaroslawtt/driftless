import { GoogleSignInController } from "./google-sign-in.controller";
import { GoogleSignInService } from "./google-sign-in.service";
import { PendingLinkStore } from "./libs/packages/pending-link-store/pending-link-store";
import { UserIdentityRepository } from "./user-identity.repository";
import { config } from "~/libs/packages/config/config";
import { database } from "~/libs/packages/database/database";
import { encrypt } from "~/libs/packages/encrypt/encrypt";
import { mailer } from "~/libs/packages/mailer/mailer";
import { OidcClient } from "~/libs/packages/oidc-client/oidc-client";
import { token } from "~/libs/packages/token/token";
import { signInLimiters } from "~/packages/auth/auth";
import { sessionService } from "~/packages/sessions/sessions";
import { userRepository } from "~/packages/users/users";

const oidcClient = new OidcClient(
  config.google ?? {
    clientId: "",
    clientSecret: "",
    issuer: "https://accounts.google.com",
    redirectUri: "http://localhost/",
  },
);
const identityRepository = new UserIdentityRepository(database.client);
// One store for this process: the pending links of the sign-in flow now and
// of the settings flow later live here (ADR-0026, decision 9).
const pendingLinkStore = new PendingLinkStore({ token });
const googleSignInService = new GoogleSignInService({
  database,
  encrypt,
  identityRepository,
  mailer,
  // Never asked while Google is off: the controller answers 404 first.
  oidcClient,
  pendingLinkStore,
  sessionService,
  signInLimiters,
  userRepository,
});
const googleSignInController = new GoogleSignInController({
  isEnabled: config.google !== null,
  service: googleSignInService,
});

export {
  googleSignInController,
  googleSignInService,
  identityRepository,
  oidcClient,
  pendingLinkStore,
};
export { PendingLinkStore } from "./libs/packages/pending-link-store/pending-link-store";
export { UserIdentityRepository } from "./user-identity.repository";
export {
  AlreadyLinkedError,
  IdentityTakenError,
  LinkExpiredError,
  NotLinkedError,
} from "./libs/exceptions/exceptions";
export { GoogleSignInMessage } from "./libs/constants/constants";
export {
  getGoogleLinkedMail,
  getGoogleUnlinkedMail,
} from "./libs/helpers/helpers";
