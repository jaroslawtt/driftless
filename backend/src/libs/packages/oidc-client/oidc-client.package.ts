import * as client from "openid-client";
import {
  OidcEmailUnverifiedError,
  OidcRejectedError,
  OidcUnavailableError,
} from "./oidc-errors.exception";

const REQUEST_TIMEOUT_SECONDS = 5;
const CLOCK_TOLERANCE_SECONDS = 60;
const DISCOVERY_LIFETIME_MS = 60 * 60 * 1000;
const SUBJECT_MAX_LENGTH = 255;
const SCOPE = "openid email profile";

// Codes of the library's ClientError that say the provider or the network
// failed, not that a token was wrong (ADR-0026, decision 5). Every other code
// is a refusal of what the provider sent.
const UNAVAILABLE_CODES: ReadonlySet<string> = new Set([
  "OAUTH_ABORT",
  "OAUTH_HTTP_REQUEST_FORBIDDEN",
  "OAUTH_INVALID_SERVER_METADATA",
  "OAUTH_MISSING_SERVER_METADATA",
  "OAUTH_REQUEST_PROTOCOL_FORBIDDEN",
  "OAUTH_RESPONSE_IS_NOT_CONFORM",
  "OAUTH_RESPONSE_IS_NOT_JSON",
  "OAUTH_TIMEOUT",
  "OAUTH_UNSUPPORTED_OPERATION",
  "OAUTH_WWW_AUTHENTICATE_CHALLENGE",
]);

// The token endpoint's own errors that mean our client is wrong (a secret or
// client id the provider does not accept): the person did nothing wrong.
const CLIENT_ERRORS: ReadonlySet<string> = new Set([
  "invalid_client",
  "unauthorized_client",
]);

type Constructor = {
  clientId: string;
  clientSecret: string;
  issuer: string;
  now?: () => number;
  redirectUri: string;
};

type AuthorizationStart = {
  codeVerifier: string;
  nonce: string;
  state: string;
  url: string;
};

// What is read of an ID token, and nothing else (ADR-0026, decision 2).
type OidcIdentity = {
  email: string;
  name: null | string;
  subject: string;
};

type ExchangeInput = { code: string; codeVerifier: string; nonce: string };

const getReason = (error: unknown): string => {
  if (error instanceof client.ClientError && error.code !== undefined) {
    return error.code;
  }

  if (error instanceof client.ResponseBodyError) {
    return `OAUTH_RESPONSE_BODY_ERROR_${error.status}`;
  }

  return "REQUEST_FAILED";
};

const isUnavailable = (error: unknown): boolean => {
  if (error instanceof client.ResponseBodyError) {
    return error.status >= 500 || CLIENT_ERRORS.has(error.error);
  }

  if (error instanceof client.ClientError) {
    return error.code !== undefined && UNAVAILABLE_CODES.has(error.code);
  }

  // A network failure, a timeout or any other thing that is not a verdict on
  // the token.
  return true;
};

// A thin wrapper over openid-client (ADR-0026, decision 2). The one place
// that turns the library on: `enableNonRepudiationChecks` is what makes it
// verify the ID token's signature against the JWKS; without it a forged
// signature is accepted. oidc-client.test.ts pushes bad-signature and
// unknown-kid tokens through exchangeCode and fails if the call is removed.
class OidcClient {
  private cached: null | { config: client.Configuration; expiresAt: number } =
    null;

  private readonly clientId: string;

  private readonly clientSecret: string;

  private discovering: null | Promise<client.Configuration> = null;

  private readonly issuer: string;

  private readonly now: () => number;

  private readonly redirectUri: string;

  public constructor({
    clientId,
    clientSecret,
    issuer,
    now = Date.now,
    redirectUri,
  }: Constructor) {
    this.clientId = clientId;
    this.clientSecret = clientSecret;
    this.issuer = issuer;
    this.now = now;
    this.redirectUri = redirectUri;
  }

  public async buildAuthorizationUrl(): Promise<AuthorizationStart> {
    const config = await this.discover();
    const codeVerifier = client.randomPKCECodeVerifier();
    const nonce = client.randomNonce();
    const state = client.randomState();
    const url = client.buildAuthorizationUrl(config, {
      code_challenge: await client.calculatePKCECodeChallenge(codeVerifier),
      code_challenge_method: "S256",
      nonce,
      prompt: "select_account",
      redirect_uri: this.redirectUri,
      scope: SCOPE,
      state,
    });

    return { codeVerifier, nonce, state, url: url.href };
  }

  // Rejects with OidcUnavailableError, OidcRejectedError or
  // OidcEmailUnverifiedError; never with the library's own errors, whose
  // messages may carry what the provider sent.
  public async exchangeCode({
    code,
    codeVerifier,
    nonce,
  }: ExchangeInput): Promise<OidcIdentity> {
    const config = await this.discover();
    const callback = new URL(this.redirectUri);

    callback.searchParams.set("code", code);

    const tokens = await client
      .authorizationCodeGrant(config, callback, {
        expectedNonce: nonce,
        idTokenExpected: true,
        pkceCodeVerifier: codeVerifier,
      })
      .catch((error: unknown) => {
        throw this.classify(error);
      });
    const claims = tokens.claims();

    if (claims === undefined) {
      throw new OidcRejectedError("NO_ID_TOKEN");
    }

    const { email, email_verified: emailVerified, name, sub } = claims;

    if (
      typeof sub !== "string" ||
      sub === "" ||
      sub.length > SUBJECT_MAX_LENGTH ||
      typeof email !== "string" ||
      email === ""
    ) {
      throw new OidcRejectedError("CLAIMS_SHAPE");
    }

    if (emailVerified !== true) {
      throw new OidcEmailUnverifiedError();
    }

    return {
      email,
      name: typeof name === "string" ? name : null,
      subject: sub,
    };
  }

  private classify(error: unknown): OidcRejectedError | OidcUnavailableError {
    const reason = getReason(error);

    return isUnavailable(error)
      ? new OidcUnavailableError(reason, { cause: error })
      : new OidcRejectedError(reason, { cause: error });
  }

  // The Configuration is kept for an hour (Google's discovery document says
  // so; its JWKS cache lives inside it). A failure is not kept, and callers
  // that arrive while one discovery runs share it.
  private async discover(): Promise<client.Configuration> {
    if (this.cached !== null && this.cached.expiresAt > this.now()) {
      return this.cached.config;
    }

    this.discovering ??= this.runDiscovery().finally(() => {
      this.discovering = null;
    });

    return await this.discovering;
  }

  private async runDiscovery(): Promise<client.Configuration> {
    const isInsecure = new URL(this.issuer).protocol === "http:";
    const config = await client
      .discovery(
        new URL(this.issuer),
        this.clientId,
        {
          client_secret: this.clientSecret,
          [client.clockTolerance]: CLOCK_TOLERANCE_SECONDS,
        },
        undefined,
        {
          // `http:` only for the fake provider outside production.
          execute: isInsecure ? [client.allowInsecureRequests] : [],
          timeout: REQUEST_TIMEOUT_SECONDS,
        },
      )
      .catch((error: unknown) => {
        throw new OidcUnavailableError(getReason(error), { cause: error });
      });

    // The one place the signature check is turned on.
    client.enableNonRepudiationChecks(config);
    this.cached = { config, expiresAt: this.now() + DISCOVERY_LIFETIME_MS };

    return config;
  }
}

export { OidcClient };
export type { AuthorizationStart, ExchangeInput, OidcIdentity };
