import { createFakeOidcProvider } from "~/libs/packages/fake-oidc-provider/fake-oidc-provider";

// The fake OpenID provider as its own process (ADR-0026, decision 12), for the
// Playwright and separate-process runs of ticket 07:
// `pnpm --filter @driftless/backend google:fake-provider`. It listens on
// 127.0.0.1 only. GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET of the backend it
// serves are FAKE_OIDC_CLIENT_ID / FAKE_OIDC_CLIENT_SECRET, and its
// GOOGLE_ISSUER is the address printed below. The control routes
// `/__control/*` set the next user and the next rejection.
const DEFAULT_PORT = 3102;
const port = Number(Bun.env["FAKE_OIDC_PORT"] ?? DEFAULT_PORT);

const provider = await createFakeOidcProvider({
  clientId: Bun.env["FAKE_OIDC_CLIENT_ID"] ?? "fake-client-id",
  clientSecret: Bun.env["FAKE_OIDC_CLIENT_SECRET"] ?? "fake-client-secret",
  port,
});

console.log(`Fake OIDC provider: GOOGLE_ISSUER=${provider.issuer}`);

const shutDown = (): void => {
  provider.stop();
  process.exit(0);
};

process.on("SIGINT", shutDown);
process.on("SIGTERM", shutDown);
