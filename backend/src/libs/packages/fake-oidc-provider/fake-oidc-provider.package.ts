import { createHash, randomUUID } from "node:crypto";
import {
  base64url,
  exportJWK,
  exportSPKI,
  generateKeyPair,
  type JWK,
  SignJWT,
} from "jose";

// A small OpenID provider for tests and e2e runs (ADR-0026, decision 12):
// discovery, JWKS, an authorization endpoint that answers at once with a
// redirect carrying a code, and a token endpoint. It listens on 127.0.0.1
// only, speaks `http:` and is never Google. It logs nothing.

const REJECTIONS = [
  "alg-hs256",
  "alg-none",
  "aud-two-no-azp",
  "azp-wrong",
  "bad-signature",
  "email-unverified",
  "expired",
  "expired-within-tolerance",
  "no-nonce",
  "token-unavailable",
  "unknown-kid",
  "wrong-aud",
  "wrong-iss",
  "wrong-nonce",
] as const;

type FakeOidcRejection = (typeof REJECTIONS)[number];

type FakeOidcUser = {
  email: string;
  email_verified: boolean;
  name?: string;
  sub: string;
};

type FakeOidcRequests = {
  discovery: number;
  jwks: number;
  lastAuthorize: null | Record<string, string>;
  token: number;
};

type Constructor = {
  clientId?: string;
  clientSecret?: string;
  // `Cache-Control` of the JWKS answer.
  jwksCacheControl?: string;
  port?: number;
};

type Key = { id: string; privateKey: CryptoKey; publicJwk: JWK };

type IssuedCode = {
  challenge: string;
  nonce: string | undefined;
  redirectUri: string;
  user: FakeOidcUser;
};

const DEFAULT_USER: FakeOidcUser = {
  email: "fake.user@example.com",
  email_verified: true,
  name: "Fake User",
  sub: "fake-subject-1",
};

const ID_TOKEN_LIFETIME_SECONDS = 300;

const isRejection = (value: unknown): value is FakeOidcRejection => {
  return REJECTIONS.some((rejection) => rejection === value);
};

const createKey = async (): Promise<Key> => {
  const { privateKey, publicKey } = await generateKeyPair("RS256", {
    extractable: true,
    modulusLength: 2048,
  });
  const id = randomUUID();

  return {
    id,
    privateKey,
    publicJwk: {
      ...(await exportJWK(publicKey)),
      alg: "RS256",
      kid: id,
      use: "sig",
    },
  };
};

class FakeOidcProvider {
  public readonly clientId: string;

  public readonly clientSecret: string;

  public issuer = "";

  public requests: FakeOidcRequests = {
    discovery: 0,
    jwks: 0,
    lastAuthorize: null,
    token: 0,
  };

  private authorizeError: null | string = null;

  private readonly codes = new Map<string, IssuedCode>();

  // The key new tokens are signed with is the last one; the others stay
  // published until removeOldKeys, as Google does while it rotates.
  private keys: Key[] = [];

  private jwksCacheControl: string;

  private rejection: FakeOidcRejection | null = null;

  private server: null | ReturnType<typeof Bun.serve> = null;

  private user: FakeOidcUser = DEFAULT_USER;

  public constructor({
    clientId = "fake-client-id",
    clientSecret = "fake-client-secret",
    jwksCacheControl = "public, max-age=3600",
  }: Constructor = {}) {
    this.clientId = clientId;
    this.clientSecret = clientSecret;
    this.jwksCacheControl = jwksCacheControl;
  }

  public async start(port = 0): Promise<this> {
    this.keys = [await createKey()];
    this.server = Bun.serve({
      fetch: (request) => this.handle(request),
      hostname: "127.0.0.1",
      port,
    });
    this.issuer = `http://127.0.0.1:${this.server.port}`;

    return this;
  }

  public stop(): void {
    void this.server?.stop(true);
    this.server = null;
  }

  // The user of the next authorizations, until another is set.
  public setUser(user: FakeOidcUser): void {
    this.user = user;
  }

  // The next token exchange issues a faulty token (or fails); consumed by it.
  public setRejection(rejection: FakeOidcRejection | null): void {
    this.rejection = rejection;
  }

  // The next /authorize redirects with `error=<value>`; consumed by it.
  public setAuthorizeError(error: null | string): void {
    this.authorizeError = error;
  }

  public setJwksCacheControl(value: string): void {
    this.jwksCacheControl = value;
  }

  // Adds a key and signs with it; the old ones stay published.
  public async rotateKey(): Promise<void> {
    this.keys = [...this.keys, await createKey()];
  }

  // Unpublishes every key but the one that signs.
  public removeOldKeys(): void {
    this.keys = this.keys.slice(-1);
  }

  public resetRequests(): void {
    this.requests = { discovery: 0, jwks: 0, lastAuthorize: null, token: 0 };
  }

  // Follows an authorization URL the way a browser would, without the
  // browser: the provider answers with a redirect to `redirect_uri`.
  public async authorize(url: string): Promise<{
    code: null | string;
    error: null | string;
    state: null | string;
  }> {
    const response = await fetch(url, { redirect: "manual" });
    const location = response.headers.get("location");

    if (location === null) {
      throw new Error(
        `The provider answered ${response.status} to /authorize.`,
      );
    }

    const { searchParams } = new URL(location);

    return {
      code: searchParams.get("code"),
      error: searchParams.get("error"),
      state: searchParams.get("state"),
    };
  }

  private get signingKey(): Key {
    const key = this.keys.at(-1);

    if (key === undefined) {
      throw new Error("The fake provider is not started.");
    }

    return key;
  }

  private async handle(request: Request): Promise<Response> {
    const url = new URL(request.url);

    switch (url.pathname) {
      case "/.well-known/openid-configuration": {
        this.requests.discovery += 1;

        return Response.json(
          {
            authorization_endpoint: `${this.issuer}/authorize`,
            code_challenge_methods_supported: ["S256"],
            id_token_signing_alg_values_supported: ["RS256"],
            issuer: this.issuer,
            jwks_uri: `${this.issuer}/jwks`,
            response_types_supported: ["code"],
            subject_types_supported: ["public"],
            token_endpoint: `${this.issuer}/token`,
            token_endpoint_auth_methods_supported: [
              "client_secret_post",
              "client_secret_basic",
            ],
          },
          { headers: { "Cache-Control": "public, max-age=3600" } },
        );
      }
      case "/jwks": {
        this.requests.jwks += 1;

        return Response.json(
          { keys: this.keys.map((key) => key.publicJwk) },
          { headers: { "Cache-Control": this.jwksCacheControl } },
        );
      }
      case "/authorize": {
        return this.authorizeRequest(url);
      }
      case "/token": {
        return await this.tokenRequest(request);
      }
      default: {
        return url.pathname.startsWith("/__control/")
          ? await this.control(request, url.pathname)
          : new Response("Not found", { status: 404 });
      }
    }
  }

  private authorizeRequest(url: URL): Response {
    const parameters = Object.fromEntries(url.searchParams);
    const redirectUri = parameters["redirect_uri"];
    const state = parameters["state"];

    this.requests.lastAuthorize = parameters;

    if (
      parameters["client_id"] !== this.clientId ||
      parameters["response_type"] !== "code" ||
      parameters["code_challenge_method"] !== "S256" ||
      parameters["code_challenge"] === undefined ||
      state === undefined ||
      !(parameters["scope"] ?? "").split(" ").includes("openid") ||
      redirectUri === undefined
    ) {
      return new Response("Invalid authorization request", { status: 400 });
    }

    const target = new URL(redirectUri);

    if (this.authorizeError !== null) {
      target.searchParams.set("error", this.authorizeError);
      target.searchParams.set("state", state);
      this.authorizeError = null;

      return new Response(null, {
        headers: { Location: target.href },
        status: 302,
      });
    }

    const code = randomUUID();

    this.codes.set(code, {
      challenge: parameters["code_challenge"],
      nonce: parameters["nonce"],
      redirectUri,
      user: this.user,
    });
    target.searchParams.set("code", code);
    target.searchParams.set("state", state);

    return new Response(null, {
      headers: { Location: target.href },
      status: 302,
    });
  }

  private async tokenRequest(request: Request): Promise<Response> {
    this.requests.token += 1;

    const body = new URLSearchParams(await request.text());
    const basic = request.headers.get("authorization");
    let clientId = body.get("client_id");
    let clientSecret = body.get("client_secret");

    if (basic?.startsWith("Basic ")) {
      const [id = "", secret = ""] = atob(basic.slice(6)).split(":");

      clientId = decodeURIComponent(id);
      clientSecret = decodeURIComponent(secret);
    }

    if (clientId !== this.clientId || clientSecret !== this.clientSecret) {
      return Response.json({ error: "invalid_client" }, { status: 401 });
    }

    if (this.rejection === "token-unavailable") {
      this.rejection = null;

      return new Response("Service unavailable", { status: 503 });
    }

    const issued = this.codes.get(body.get("code") ?? "");

    this.codes.delete(body.get("code") ?? "");

    const verifier = body.get("code_verifier") ?? "";
    const challenge = createHash("sha256").update(verifier).digest("base64url");

    if (
      body.get("grant_type") !== "authorization_code" ||
      issued === undefined ||
      body.get("redirect_uri") !== issued.redirectUri ||
      challenge !== issued.challenge
    ) {
      return Response.json({ error: "invalid_grant" }, { status: 400 });
    }

    const rejection = this.rejection;

    this.rejection = null;

    return Response.json({
      access_token: randomUUID(),
      expires_in: 3600,
      id_token: await this.issueIdToken(issued, rejection),
      scope: "openid email profile",
      token_type: "Bearer",
    });
  }

  private async issueIdToken(
    issued: IssuedCode,
    rejection: FakeOidcRejection | null,
  ): Promise<string> {
    const now = Math.floor(Date.now() / 1000);
    const { user } = issued;
    const claims: Record<string, unknown> = {
      email: user.email,
      email_verified:
        rejection === "email-unverified" ? false : user.email_verified,
      sub: user.sub,
      ...(user.name === undefined ? {} : { name: user.name }),
      ...(rejection === "no-nonce" || issued.nonce === undefined
        ? {}
        : {
            nonce: rejection === "wrong-nonce" ? "another-nonce" : issued.nonce,
          }),
    };
    let audience: string | string[] =
      rejection === "wrong-aud" ? "another-client" : this.clientId;

    if (rejection === "aud-two-no-azp" || rejection === "azp-wrong") {
      audience = [this.clientId, "another-client"];
    }

    if (rejection === "azp-wrong") {
      claims["azp"] = "another-client";
    }

    let expiresAt = now + ID_TOKEN_LIFETIME_SECONDS;

    if (rejection === "expired") {
      expiresAt = now - 120;
    } else if (rejection === "expired-within-tolerance") {
      expiresAt = now - 30;
    }

    const jwt = new SignJWT(claims)
      .setAudience(audience)
      .setExpirationTime(expiresAt)
      .setIssuedAt(now - 400)
      .setIssuer(rejection === "wrong-iss" ? "http://127.0.0.1:1" : this.issuer)
      .setSubject(user.sub);
    const key = this.signingKey;

    if (rejection === "alg-none") {
      const header = base64url.encode(
        JSON.stringify({ alg: "none", typ: "JWT" }),
      );
      const payload = base64url.encode(
        JSON.stringify({
          ...claims,
          aud: audience,
          exp: expiresAt,
          iat: now,
          iss: this.issuer,
          sub: user.sub,
        }),
      );

      return `${header}.${payload}.`;
    }

    if (rejection === "alg-hs256") {
      // HS256 with the public key as the secret: the classic confusion.
      const secret = new TextEncoder().encode(
        await exportSPKI(await this.publicKeyOf(key)),
      );

      return await jwt
        .setProtectedHeader({ alg: "HS256", kid: key.id })
        .sign(secret);
    }

    if (rejection === "unknown-kid") {
      const stranger = await createKey();

      return await jwt
        .setProtectedHeader({ alg: "RS256", kid: stranger.id })
        .sign(stranger.privateKey);
    }

    const token = await jwt
      .setProtectedHeader({ alg: "RS256", kid: key.id })
      .sign(key.privateKey);

    if (rejection === "bad-signature") {
      const [header, payload, signature = ""] = token.split(".");
      const forged = `${signature.slice(0, -6)}${signature.endsWith("AAAAAA") ? "BBBBBB" : "AAAAAA"}`;

      return `${header}.${payload}.${forged}`;
    }

    return token;
  }

  private async publicKeyOf(key: Key): Promise<CryptoKey> {
    const { importJWK } = await import("jose");
    const imported = await importJWK(key.publicJwk, "RS256");

    if (!(imported instanceof CryptoKey)) {
      throw new TypeError("Unexpected key type");
    }

    return imported;
  }

  // The control routes of the standalone script (loopback only): a test that
  // runs the provider in another process drives it through them.
  private async control(request: Request, path: string): Promise<Response> {
    const body: unknown =
      request.method === "POST" ? await request.json().catch(() => ({})) : {};
    const record = typeof body === "object" && body !== null ? body : {};

    switch (path) {
      case "/__control/user": {
        const { email, email_verified, name, sub } =
          record as Partial<FakeOidcUser>;

        if (typeof sub !== "string" || typeof email !== "string") {
          return new Response("Invalid user", { status: 400 });
        }

        this.setUser({
          email,
          email_verified: email_verified !== false,
          sub,
          ...(typeof name === "string" ? { name } : {}),
        });

        break;
      }
      case "/__control/rejection": {
        const { rejection } = record as { rejection?: unknown };

        if (rejection !== null && !isRejection(rejection)) {
          return new Response("Unknown rejection", { status: 400 });
        }

        this.setRejection(rejection);

        break;
      }
      case "/__control/authorize-error": {
        const { error } = record as { error?: unknown };

        this.setAuthorizeError(typeof error === "string" ? error : null);

        break;
      }
      case "/__control/rotate-key": {
        await this.rotateKey();

        break;
      }
      case "/__control/remove-old-keys": {
        this.removeOldKeys();

        break;
      }
      case "/__control/reset": {
        this.resetRequests();
        this.setRejection(null);
        this.setAuthorizeError(null);

        break;
      }
      case "/__control/requests": {
        return Response.json(this.requests);
      }
      default: {
        return new Response("Not found", { status: 404 });
      }
    }

    return new Response(null, { status: 204 });
  }
}

const createFakeOidcProvider = async (
  options: Constructor = {},
): Promise<FakeOidcProvider> => {
  return await new FakeOidcProvider(options).start(options.port);
};

export { createFakeOidcProvider, type FakeOidcProvider, REJECTIONS };
export type { FakeOidcRejection, FakeOidcRequests, FakeOidcUser };
