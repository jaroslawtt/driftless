import { afterAll, describe, expect, test } from "bun:test";
import { OidcClient } from "../oidc-client/oidc-client";
import { createFakeOidcProvider } from "./fake-oidc-provider";

// The provider also runs as its own process (ADR-0026, decision 12), for the
// Playwright and separate-process runs of ticket 07. This starts the real
// script and drives it over HTTP, control routes included.
const BACKEND_ROOT = `${import.meta.dir}/../../../..`;
const REDIRECT_URI = "http://localhost:3000/api/auth/google/callback";

const child: { process: null | ReturnType<typeof Bun.spawn> } = {
  process: null,
};

afterAll(() => {
  child.process?.kill();
});

const readIssuer = async (
  stream: ReadableStream<Uint8Array>,
): Promise<string> => {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let output = "";

  for (;;) {
    const { done, value } = await reader.read();

    if (done) {
      throw new Error(
        `The script exited without printing an issuer: ${output}`,
      );
    }

    output += decoder.decode(value);

    const match = /GOOGLE_ISSUER=(http:\/\/127\.0\.0\.1:\d+)/u.exec(output);

    if (match?.[1] !== undefined) {
      reader.releaseLock();

      return match[1];
    }
  }
};

describe("the fake OIDC provider", () => {
  test("runs in a test process on a port of its own", async () => {
    const provider = await createFakeOidcProvider();

    try {
      const response = await fetch(
        `${provider.issuer}/.well-known/openid-configuration`,
      );

      expect(((await response.json()) as { issuer: string }).issuer).toBe(
        provider.issuer,
      );
      expect(new URL(provider.issuer).hostname).toBe("127.0.0.1");
    } finally {
      provider.stop();
    }
  });

  test("runs as a separate script and is driven over its control routes", async () => {
    const port = 20_000 + Math.floor(Math.random() * 20_000);

    child.process = Bun.spawn(
      ["bun", "run", "src/scripts/fake-oidc-provider.ts"],
      {
        cwd: BACKEND_ROOT,
        env: { ...Bun.env, FAKE_OIDC_PORT: String(port) },
        stderr: "pipe",
        stdout: "pipe",
      },
    );

    const issuer = await readIssuer(
      child.process.stdout as ReadableStream<Uint8Array>,
    );

    expect(issuer).toBe(`http://127.0.0.1:${port}`);

    const control = async (path: string, body: unknown): Promise<Response> => {
      return await fetch(`${issuer}/__control/${path}`, {
        body: JSON.stringify(body),
        headers: { "content-type": "application/json" },
        method: "POST",
      });
    };
    const oidc = new OidcClient({
      clientId: "fake-client-id",
      clientSecret: "fake-client-secret",
      issuer,
      redirectUri: REDIRECT_URI,
    });
    const signIn = async (): Promise<
      ReturnType<OidcClient["exchangeCode"]>
    > => {
      const start = await oidc.buildAuthorizationUrl();
      const redirect = await fetch(start.url, { redirect: "manual" });
      const code = new URL(
        redirect.headers.get("location") ?? "",
      ).searchParams.get("code");

      return await oidc.exchangeCode({
        code: code ?? "",
        codeVerifier: start.codeVerifier,
        nonce: start.nonce,
      });
    };

    expect(
      (await control("user", { email: "a@example.com", sub: "scripted" }))
        .status,
    ).toBe(204);
    expect(await signIn()).toMatchObject({
      email: "a@example.com",
      subject: "scripted",
    });

    expect(
      (await control("rejection", { rejection: "bad-signature" })).status,
    ).toBe(204);
    expect(
      await signIn().then(
        () => "accepted",
        () => "refused",
      ),
    ).toBe("refused");

    expect(
      (await control("rejection", { rejection: "no-such-fault" })).status,
    ).toBe(400);

    const requests = (await (
      await fetch(`${issuer}/__control/requests`)
    ).json()) as {
      discovery: number;
      token: number;
    };

    expect(requests.discovery).toBe(1);
    expect(requests.token).toBe(2);
  });
});
