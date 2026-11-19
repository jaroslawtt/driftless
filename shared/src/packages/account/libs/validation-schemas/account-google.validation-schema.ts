import { z } from "zod";
import { GoogleSignInRule } from "../../../auth/auth";
import { UserValidationMessage } from "../../../users/users";

// The Google identity of the caller as the settings show it (ADR-0026,
// decision 5): the address Google reported at the link and when it was made.
const accountGoogleIdentity = z.strictObject({
  email: z.string(),
  linkedAt: z.iso.datetime(),
});

// GET /account/google.
const accountGoogleResponse = z.strictObject({
  identity: accountGoogleIdentity.nullable(),
  hasPassword: z.boolean(),
});

// POST /account/google/pending: the same fields as POST /auth/google.
const accountGooglePendingRequest = z.strictObject({
  code: z.string().min(1).max(GoogleSignInRule.CODE_MAX_LENGTH),
  codeVerifier: z
    .string()
    .min(GoogleSignInRule.CODE_VERIFIER_MIN_LENGTH)
    .max(GoogleSignInRule.CODE_VERIFIER_MAX_LENGTH)
    .regex(GoogleSignInRule.CODE_VERIFIER_PATTERN),
  nonce: z.string().min(1).max(GoogleSignInRule.NONCE_MAX_LENGTH),
});

const accountGooglePendingResponse = z.strictObject({
  linkToken: z.string().regex(GoogleSignInRule.LINK_TOKEN_PATTERN),
  email: z.string(),
});

// POST /account/google: the pending link's token and the account's password,
// read by length only as every password check is.
const accountGoogleLinkRequest = z.strictObject({
  linkToken: z.string().regex(GoogleSignInRule.LINK_TOKEN_PATTERN),
  password: z.string().min(1, UserValidationMessage.PASSWORD_REQUIRED),
});

const accountGoogleLinkResponse = z.strictObject({
  identity: accountGoogleIdentity,
});

// POST /account/google/disconnect.
const accountGoogleDisconnectRequest = z.strictObject({
  password: z.string().min(1, UserValidationMessage.PASSWORD_REQUIRED),
});

// POST /account/password/setup: no fields; an empty body is as good.
const accountPasswordSetupRequest = z.strictObject({});

const accountPasswordSetupResponse = z.strictObject({ message: z.string() });

export {
  accountGoogleDisconnectRequest,
  accountGoogleIdentity,
  accountGoogleLinkRequest,
  accountGoogleLinkResponse,
  accountGooglePendingRequest,
  accountGooglePendingResponse,
  accountGoogleResponse,
  accountPasswordSetupRequest,
  accountPasswordSetupResponse,
};
