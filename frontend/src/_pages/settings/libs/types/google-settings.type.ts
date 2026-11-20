import { type AccountGoogleResponseDto } from "@shared/index";

// What /settings knows of Google, read on the server: `off` with Google not
// configured (404) or a failed read (the section is not drawn and the account
// is taken to have a password, as before the epic), else the identity and
// whether the account has a password.
type GoogleSettings =
  | { status: "off" }
  | {
      status: "on";
      hasPassword: AccountGoogleResponseDto["hasPassword"];
      identity: AccountGoogleResponseDto["identity"];
    };

export { type GoogleSettings };
