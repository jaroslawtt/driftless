import { z } from "zod";
import { UserValidationMessage } from "../../../users/libs/enums/enums";
import { GoogleSignInErrorCode, GoogleSignInRule } from "../enums/enums";

// POST /auth/google/authorization (ADR-0026, decision 1): no body fields;
// the intent lives in the frontend's cookie, not here.
const googleAuthorizationRequest = z.strictObject({});

const googleAuthorizationResponse = z.object({
  url: z.url(),
  state: z.string().min(1),
  nonce: z.string().min(1),
  codeVerifier: z.string().min(1),
});

// POST /auth/google (ADR-0026, decision 5).
const googleSignInRequest = z.strictObject({
  code: z.string().min(1).max(GoogleSignInRule.CODE_MAX_LENGTH),
  codeVerifier: z
    .string()
    .min(GoogleSignInRule.CODE_VERIFIER_MIN_LENGTH)
    .max(GoogleSignInRule.CODE_VERIFIER_MAX_LENGTH)
    .regex(GoogleSignInRule.CODE_VERIFIER_PATTERN),
  nonce: z.string().min(1).max(GoogleSignInRule.NONCE_MAX_LENGTH),
});

// POST /auth/google/link (ADR-0026, decision 5): the pending link's token and
// the password of the account it names, read by length only as sign-in does.
const googleLinkRequest = z.strictObject({
  linkToken: z.string().regex(GoogleSignInRule.LINK_TOKEN_PATTERN),
  password: z.string().min(1, UserValidationMessage.PASSWORD_REQUIRED),
});

const googleEnabledResponse = z.object({ enabled: z.boolean() });

const googleLinkRequiredResponse = z.object({
  code: z.literal(GoogleSignInErrorCode.LINK_REQUIRED),
  message: z.string(),
  linkToken: z.string().regex(GoogleSignInRule.LINK_TOKEN_PATTERN),
  email: z.string(),
});

const googleSignInError = z.object({
  code: z.enum(GoogleSignInErrorCode),
  message: z.string(),
});

export {
  googleAuthorizationRequest,
  googleAuthorizationResponse,
  googleEnabledResponse,
  googleLinkRequest,
  googleLinkRequiredResponse,
  googleSignInError,
  googleSignInRequest,
};
