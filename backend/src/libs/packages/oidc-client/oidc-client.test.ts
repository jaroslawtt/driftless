import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";
import {
  createFakeOidcProvider,
  type FakeOidcProvider,
  type FakeOidcRejection,
} from "../fake-oidc-provider/fake-oidc-provider";
import {
  OidcClient,
  OidcEmailUnverifiedError,
  OidcRejectedError,
  OidcUnavailableError,
} from "./oidc-client";

const REDIRECT_URI = "http://localhost:3000/api/auth/google/callback";
const USER = {
  email: "Ada.Lovelace@Example.com",
  email_verified: true,
  name: "Ada Lovelace",
  sub: "subject-ada",
};

let provider: FakeOidcProvider;
let now = Date.now();

const createClient = (): OidcClient => {
  return new OidcClient({
    clientId: provider.clientId,
    clientSecret: provider.clientSecret,
    issuer: provider.issuer,
    now: () => now,
    redirectUri: REDIRECT_URI,
  });
};

// A whole flow without a browser: the authorization URL, the provider's
// redirect, the code exchange.
const exchange = async (
  oidc: OidcClient,
  overrides: { nonce?: string } = {},
): ReturnType<OidcClient["exchangeCode"]> => {
  const start = await oidc.buildAuthorizationUrl();
  const { code } = await provider.authorize(start.url);

  return await oidc.exchangeCode({
    code: code ?? "",
    codeVerifier: start.codeVerifier,
    nonce: overrides.nonce ?? start.nonce,
  });
};

const rejectionOf = async (promise: Promise<unknown>): Promise<unknown> => {
  return await promise.then(
    () => null,
    (error: unknown) => error,
  );
};

beforeAll(async () => {
  provider = await createFakeOidcProvider();
});

afterAll(() => {
  provider.stop();
});

beforeEach(() => {
  now = Date.now();
  provider.setUser(USER);
  provider.setRejection(null);
  provider.setAuthorizeError(null);
  provider.setJwksCacheControl("public, max-age=3600");
  provider.resetRequests();
});

describe("OidcClient", () => {
  test("builds the authorization URL ADR-0026 prescribes", async () => {
    const start = await createClient().buildAuthorizationUrl();
    const url = new URL(start.url);

    expect(url.origin + url.pathname).toBe(`${provider.issuer}/authorize`);
    expect(url.searchParams.get("client_id")).toBe(provider.clientId);
    expect(url.searchParams.get("redirect_uri")).toBe(REDIRECT_URI);
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("scope")).toBe("openid email profile");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("prompt")).toBe("select_account");
    expect(url.searchParams.get("access_type")).toBeNull();
    expect(url.searchParams.get("state")).toBe(start.state);
    expect(url.searchParams.get("nonce")).toBe(start.nonce);
    expect(url.searchParams.get("code_challenge")).not.toBe(start.codeVerifier);
  });

  test("exchanges a code and reads only the subject, the email and the name", async () => {
    expect(await exchange(createClient())).toEqual({
      email: USER.email,
      name: USER.name,
      subject: USER.sub,
    });
  });

  test("keeps the discovery document for an hour and asks again after it", async () => {
    const oidc = createClient();

    await exchange(oidc);
    await exchange(oidc);

    expect(provider.requests.discovery).toBe(1);

    now += 61 * 60 * 1000;
    await exchange(oidc);

    expect(provider.requests.discovery).toBe(2);
  });

  test("shares one discovery between calls that arrive together", async () => {
    const oidc = createClient();

    await Promise.all([
      oidc.buildAuthorizationUrl(),
      oidc.buildAuthorizationUrl(),
      oidc.buildAuthorizationUrl(),
    ]);

    expect(provider.requests.discovery).toBe(1);
  });

  test("does not keep a failed discovery", async () => {
    const oidc = new OidcClient({
      clientId: provider.clientId,
      clientSecret: provider.clientSecret,
      issuer: "http://127.0.0.1:1",
      redirectUri: REDIRECT_URI,
    });

    expect(await rejectionOf(oidc.buildAuthorizationUrl())).toBeInstanceOf(
      OidcUnavailableError,
    );
    expect(await rejectionOf(oidc.buildAuthorizationUrl())).toBeInstanceOf(
      OidcUnavailableError,
    );
  });

  // Each of these is a token ADR-0026, decision 5 refuses. `bad-signature` and
  // `unknown-kid` are the ones that turn red when enableNonRepudiationChecks
  // is dropped from `discover`: without it the library accepts both.
  const REFUSED: FakeOidcRejection[] = [
    "bad-signature",
    "unknown-kid",
    "wrong-aud",
    "wrong-iss",
    "wrong-nonce",
    "no-nonce",
    "expired",
    "alg-none",
    "alg-hs256",
    "azp-wrong",
    "aud-two-no-azp",
  ];

  for (const rejection of REFUSED) {
    test(`refuses a token with the fault "${rejection}"`, async () => {
      provider.setRejection(rejection);

      expect(await rejectionOf(exchange(createClient()))).toBeInstanceOf(
        OidcRejectedError,
      );
    });
  }

  test("accepts an expiry 30 seconds in the past (the tolerance is 60)", async () => {
    provider.setRejection("expired-within-tolerance");

    expect((await exchange(createClient())).subject).toBe(USER.sub);
  });

  test("refuses the nonce of another flow", async () => {
    expect(
      await rejectionOf(exchange(createClient(), { nonce: "another-nonce" })),
    ).toBeInstanceOf(OidcRejectedError);
  });

  test("reports an unverified email as its own error", async () => {
    provider.setRejection("email-unverified");

    expect(await rejectionOf(exchange(createClient()))).toBeInstanceOf(
      OidcEmailUnverifiedError,
    );
  });

  test("answers unavailable when the token endpoint fails", async () => {
    provider.setRejection("token-unavailable");

    expect(await rejectionOf(exchange(createClient()))).toBeInstanceOf(
      OidcUnavailableError,
    );
  });

  test("answers unavailable for a client the provider does not accept", async () => {
    const oidc = new OidcClient({
      clientId: provider.clientId,
      clientSecret: "the wrong secret",
      issuer: provider.issuer,
      redirectUri: REDIRECT_URI,
    });

    expect(await rejectionOf(exchange(oidc))).toBeInstanceOf(
      OidcUnavailableError,
    );
  });

  test("refuses a code used twice and a wrong code verifier", async () => {
    const oidc = createClient();
    const start = await oidc.buildAuthorizationUrl();
    const { code } = await provider.authorize(start.url);
    const input = {
      code: code ?? "",
      codeVerifier: start.codeVerifier,
      nonce: start.nonce,
    };

    await oidc.exchangeCode(input);

    expect(await rejectionOf(oidc.exchangeCode(input))).toBeInstanceOf(
      OidcRejectedError,
    );

    const second = await oidc.buildAuthorizationUrl();
    const { code: secondCode } = await provider.authorize(second.url);

    expect(
      await rejectionOf(
        oidc.exchangeCode({
          code: secondCode ?? "",
          codeVerifier: start.codeVerifier,
          nonce: second.nonce,
        }),
      ),
    ).toBeInstanceOf(OidcRejectedError);
  });

  test("an unknown kid rereads the JWKS once, and only when the cache is older than 60 seconds", async () => {
    const oidc = createClient();
    const originalNow = Date.now;

    try {
      await exchange(oidc);

      expect(provider.requests.jwks).toBe(1);

      // A key added after the cache was filled: inside the minute it is not
      // read, the sign-in is refused.
      await provider.rotateKey();
      Date.now = () => originalNow() + 10_000;

      expect(await rejectionOf(exchange(oidc))).toBeInstanceOf(
        OidcRejectedError,
      );
      expect(provider.requests.jwks).toBe(1);

      // Past it, one reread and the new key verifies; later tokens read nothing.
      Date.now = () => originalNow() + 61_000;
      await exchange(oidc);

      expect(provider.requests.jwks).toBe(2);

      await exchange(oidc);

      expect(provider.requests.jwks).toBe(2);
    } finally {
      Date.now = originalNow;
    }
  });
});
