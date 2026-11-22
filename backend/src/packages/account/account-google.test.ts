import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  spyOn,
  test,
} from "bun:test";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { AccountController } from "./account.controller";
import { AccountRepository } from "./account.repository";
import { AccountService } from "./account.service";
import { ApiPath } from "~/libs/enums/enums";
import { database } from "~/libs/packages/database/database";
import { encrypt } from "~/libs/packages/encrypt/encrypt";
import {
  createFakeOidcProvider,
  type FakeOidcProvider,
  type FakeOidcUser,
} from "~/libs/packages/fake-oidc-provider/fake-oidc-provider";
import { InMemoryMailer, mailer } from "~/libs/packages/mailer/mailer";
import { OidcClient } from "~/libs/packages/oidc-client/oidc-client";
import { serverApp } from "~/libs/packages/server-application/server-application";
import { ServerApplication } from "~/libs/packages/server-application/server-application.package";
import { token } from "~/libs/packages/token/token";
import { createSessionPlugin } from "~/libs/plugins/plugins";
import { deleteTestUsers } from "~/libs/test-helpers/test-helpers";
import { createSignInLimiters } from "~/packages/auth/libs/helpers/helpers";
import { DocumentRepository } from "~/packages/documents/document.repository";
import { GoogleSignInController } from "~/packages/google-sign-in/google-sign-in.controller";
import { GoogleSignInService } from "~/packages/google-sign-in/google-sign-in.service";
import { PendingLinkStore } from "~/packages/google-sign-in/libs/packages/pending-link-store/pending-link-store";
import { userIdentityModel } from "~/packages/google-sign-in/user-identity.model";
import { UserIdentityRepository } from "~/packages/google-sign-in/user-identity.repository";
import { passwordResetTokenModel } from "~/packages/password-reset/password-reset-token.model";
import { PasswordResetRepository } from "~/packages/password-reset/password-reset.repository";
import { PasswordResetService } from "~/packages/password-reset/password-reset.service";
import { sessionModel } from "~/packages/sessions/session.model";
import { SessionRepository } from "~/packages/sessions/session.repository";
import { SessionService } from "~/packages/sessions/session.service";
import { userAvatarService } from "~/packages/user-avatars/user-avatars";
import { userModel } from "~/packages/users/user.model";
import { UserEntity, userRepository } from "~/packages/users/users";

// The Google settings routes and "Set a password" (ticket google-sign-in/04,
// ADR-0026) on the fake provider. driftless_test is shared: every test makes
// its own users and afterEach deletes only them (sessions, identities and
// reset tokens go by cascade).
const PASSWORD = "lovelace1";
const REDIRECT_URI = "http://localhost:3000/api/auth/google/callback";
const FRONTEND_ORIGIN = "http://localhost:3000";
const createdIds: string[] = [];

let provider: FakeOidcProvider;

beforeAll(async () => {
  provider = await createFakeOidcProvider();
});

afterAll(() => {
  provider.stop();
});

afterEach(async () => {
  const ids = createdIds.splice(0);

  if (ids.length > 0) {
    await deleteTestUsers(ids);
  }
});

type Json = Record<string, unknown>;

type Built = {
  app: Hono;
  box: InMemoryMailer;
  clock: { now: number };
  oidc: OidcClient;
  pendingLinkStore: PendingLinkStore;
  // What the revocation listener heard.
  revoked: string[];
  sessionService: SessionService;
  verify: ReturnType<typeof spyOn>;
};

const NO_CONTROLLERS = Object.fromEntries(
  Object.values(ApiPath).map((path) => [path, { routes: new Hono() }]),
) as unknown as ConstructorParameters<
  typeof ServerApplication
>[0]["controllers"];

const identityRepository = new UserIdentityRepository(database.client);

const build = ({ isGoogleEnabled = true } = {}): Built => {
  const clock = { now: Date.now() };
  const box = new InMemoryMailer();
  const revoked: string[] = [];
  const sessionService = new SessionService({
    sessionRepository: new SessionRepository(database.client),
    token,
  });

  sessionService.setRevocationListener({
    onSessionRevoked: (tokenHash) => {
      revoked.push(tokenHash);
    },
  });

  const pendingLinkStore = new PendingLinkStore({
    now: () => clock.now,
    token,
  });
  const oidc = new OidcClient({
    clientId: provider.clientId,
    clientSecret: provider.clientSecret,
    issuer: provider.issuer,
    redirectUri: REDIRECT_URI,
  });
  const passwordResetService = new PasswordResetService({
    database,
    encrypt,
    frontendOrigin: FRONTEND_ORIGIN,
    mailer: box,
    now: () => clock.now,
    passwordResetRepository: new PasswordResetRepository(database.client),
    sessionService,
    token,
    userRepository,
  });
  const verify = spyOn(encrypt, "verify");
  const service = new AccountService({
    accountRepository: new AccountRepository(database.client),
    database,
    documentRepository: new DocumentRepository(database.client),
    documentService: { announceDeleted: async () => {} },
    encrypt,
    google: isGoogleEnabled
      ? { identityRepository, oidcClient: oidc, pendingLinkStore }
      : undefined,
    mailer: box,
    now: () => clock.now,
    passwordResetService,
    sessionService,
    userAvatarService,
    userRepository,
  });
  const googleSignIn = new GoogleSignInService({
    database,
    encrypt,
    identityRepository,
    mailer: box,
    oidcClient: oidc,
    pendingLinkStore: new PendingLinkStore({ token }),
    sessionService,
    signInLimiters: createSignInLimiters(),
    userRepository,
  });
  const app = new ServerApplication({
    controllers: {
      ...NO_CONTROLLERS,
      [ApiPath.ACCOUNT]: new AccountController({
        accountService: service,
        isGoogleEnabled,
        sessionPlugin: createSessionPlugin({
          authenticate: async (sessionToken) => {
            const session = await sessionService.findValid(sessionToken);

            if (session === null) {
              return null;
            }

            const user = await userRepository.find(session.toObject().userId);

            return user === null
              ? null
              : {
                  sessionId: session.toObject().id,
                  user: user.toObject(),
                };
          },
          touchSession: async () => {},
        }),
      }),
      [ApiPath.AUTH]: new GoogleSignInController({
        isEnabled: true,
        service: googleSignIn,
      }),
    },
    port: 0,
  }).app;

  return {
    app,
    box,
    clock,
    oidc,
    pendingLinkStore,
    revoked,
    sessionService,
    verify,
  };
};

type Account = { email: string; id: string; token: string };

const uniqueEmail = (): string =>
  `account-google-${crypto.randomUUID()}@example.com`;

// An account made straight in the database, with a session. `password: false`
// is an account that signs in with Google only.
const createAccount = async (
  built: Built,
  { password = true }: { password?: boolean } = {},
): Promise<Account> => {
  const email = uniqueEmail();
  const user = await userRepository.create(
    UserEntity.initializeNew({
      email,
      fullName: "Ada Lovelace",
      passwordHash: password ? await encrypt.hash(PASSWORD) : null,
    }),
  );
  const { id } = user.toObject();

  createdIds.push(id);

  const created = await built.sessionService.create(id);

  return { email, id, token: created.token };
};

const uniqueUser = (): FakeOidcUser => {
  return {
    email: `google-${crypto.randomUUID()}@example.com`,
    email_verified: true,
    name: "Grace Hopper",
    sub: `sub-${crypto.randomUUID()}`,
  };
};

const call = async (
  built: Built,
  {
    body,
    method = "POST",
    path,
    sessionToken,
  }: {
    body?: unknown;
    method?: "GET" | "POST";
    path: string;
    sessionToken?: string;
  },
): Promise<Response> => {
  return await built.app.request(`/account${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      ...(sessionToken === undefined
        ? {}
        : { authorization: `Bearer ${sessionToken}` }),
    },
    ...(body === undefined
      ? {}
      : { body: typeof body === "string" ? body : JSON.stringify(body) }),
  });
};

// The code and the verifier of a flow the browser ran against the provider.
const getCode = async (
  built: Built,
  user: FakeOidcUser,
): Promise<{ code: string; codeVerifier: string; nonce: string }> => {
  provider.setUser(user);

  const start = await built.oidc.buildAuthorizationUrl();
  const { code } = await provider.authorize(start.url);

  return {
    code: code ?? "",
    codeVerifier: start.codeVerifier,
    nonce: start.nonce,
  };
};

const startPending = async (
  built: Built,
  account: Account,
  user: FakeOidcUser,
): Promise<Response> => {
  return await call(built, {
    body: await getCode(built, user),
    path: "/google/pending",
    sessionToken: account.token,
  });
};

const pendingToken = async (
  built: Built,
  account: Account,
  user: FakeOidcUser,
): Promise<string> => {
  const response = await startPending(built, account, user);
  const body = (await response.json()) as Json;

  expect(response.status).toBe(200);

  return String(body["linkToken"]);
};

const identitiesOf = async (userId: string) => {
  return await database.client
    .select()
    .from(userIdentityModel)
    .where(eq(userIdentityModel.userId, userId));
};

const sessionsOf = async (userId: string) => {
  return await database.client
    .select({ tokenHash: sessionModel.tokenHash })
    .from(sessionModel)
    .where(eq(sessionModel.userId, userId));
};

const resetTokensOf = async (userId: string) => {
  return await database.client
    .select()
    .from(passwordResetTokenModel)
    .where(eq(passwordResetTokenModel.userId, userId));
};

let quietWarn: ReturnType<typeof spyOn> | null = null;

beforeEach(() => {
  provider.setRejection(null);
  quietWarn = spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  quietWarn?.mockRestore();
  (spyOn(encrypt, "verify") as ReturnType<typeof spyOn>).mockRestore();
});

describe("GET /account/google", () => {
  test("an account with a password and no identity", async () => {
    const built = build();
    const account = await createAccount(built);
    const response = await call(built, {
      method: "GET",
      path: "/google",
      sessionToken: account.token,
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      hasPassword: true,
      identity: null,
    });
  });

  test("an account with no password and an identity; it spends no bucket", async () => {
    const built = build();
    const account = await createAccount(built, { password: false });
    const user = uniqueUser();

    await identityRepository.create({
      email: user.email,
      provider: "google",
      subject: user.sub,
      userId: account.id,
    });

    for (let attempt = 0; attempt < 8; attempt += 1) {
      const response = await call(built, {
        method: "GET",
        path: "/google",
        sessionToken: account.token,
      });
      const body = (await response.json()) as Json;

      expect(response.status).toBe(200);
      expect(body["hasPassword"]).toBe(false);
      expect(body["identity"]).toMatchObject({ email: user.email });
      expect(
        Number.isNaN(
          Date.parse(String((body["identity"] as Json)["linkedAt"])),
        ),
      ).toBe(false);
    }
  });

  test("401 without a session, and 404 with Google off, session or not", async () => {
    const built = build();
    const off = build({ isGoogleEnabled: false });
    const account = await createAccount(off);

    expect((await call(built, { method: "GET", path: "/google" })).status).toBe(
      401,
    );

    for (const [method, path] of [
      ["GET", "/google"],
      ["POST", "/google"],
      ["POST", "/google/pending"],
      ["POST", "/google/disconnect"],
    ] as const) {
      const bare = await call(off, { body: {}, method, path });
      const signedIn = await call(off, {
        body: {},
        method,
        path,
        sessionToken: account.token,
      });

      expect(bare.status).toBe(404);
      expect(signedIn.status).toBe(404);
    }
  });
});

describe("linking Google in the settings", () => {
  test("pending, then the right password: the identity, the google-linked mail to the account", async () => {
    const built = build();
    const account = await createAccount(built);
    const user = uniqueUser();
    const linkToken = await pendingToken(built, account, user);

    // Nothing is written before the password.
    expect(await identitiesOf(account.id)).toHaveLength(0);

    const response = await call(built, {
      body: { linkToken, password: PASSWORD },
      path: "/google",
      sessionToken: account.token,
    });
    const body = (await response.json()) as Json;

    expect(response.status).toBe(200);
    expect(body["identity"]).toMatchObject({ email: user.email });

    const [row] = await identitiesOf(account.id);

    expect(row).toMatchObject({ email: user.email, subject: user.sub });
    await Bun.sleep(20);

    const mails = built.box.findByKind("google-linked");

    expect(mails).toHaveLength(1);
    expect(mails[0]?.to).toBe(account.email);
    expect(mails[0]?.text).not.toContain(user.email);
    expect(mails[0]?.text).toContain("g***@example.com");
  });

  test("pending answers the address; unverified 422, a refused token 401, a link for a held account 409", async () => {
    const built = build();
    const account = await createAccount(built);
    const user = uniqueUser();
    const ok = await startPending(built, account, user);

    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ email: user.email });

    provider.setRejection("email-unverified");

    const unverified = await startPending(built, account, uniqueUser());

    expect(unverified.status).toBe(422);
    expect(await unverified.json()).toMatchObject({ code: "email-unverified" });

    provider.setRejection("bad-signature");

    const rejected = await startPending(built, account, uniqueUser());

    expect(rejected.status).toBe(401);
    expect(await rejected.json()).toMatchObject({ code: "google-rejected" });
    expect(await identitiesOf(account.id)).toHaveLength(0);
  });

  test("a wrong password is 403 wrong-password, writes nothing and keeps the link", async () => {
    const built = build();
    const account = await createAccount(built);
    const linkToken = await pendingToken(built, account, uniqueUser());
    const wrong = await call(built, {
      body: { linkToken, password: "not-the-password" },
      path: "/google",
      sessionToken: account.token,
    });

    expect(wrong.status).toBe(403);
    expect(await wrong.json()).toMatchObject({ code: "wrong-password" });
    expect(await identitiesOf(account.id)).toHaveLength(0);
    expect(built.box.findByKind("google-linked")).toHaveLength(0);

    const right = await call(built, {
      body: { linkToken, password: PASSWORD },
      path: "/google",
      sessionToken: account.token,
    });

    expect(right.status).toBe(200);
  });

  test("another user's, an unknown and an expired link are 404 link-expired", async () => {
    const built = build();
    const account = await createAccount(built);
    const other = await createAccount(built);
    const stranger = await pendingToken(built, other, uniqueUser());
    const mine = await pendingToken(built, account, uniqueUser());

    for (const linkToken of [stranger, token.generate()]) {
      const response = await call(built, {
        body: { linkToken, password: PASSWORD },
        path: "/google",
        sessionToken: account.token,
      });

      expect(response.status).toBe(404);
      expect(await response.json()).toMatchObject({ code: "link-expired" });
    }

    // The stranger's link was not spent by this caller's try.
    const strangerOwn = await call(built, {
      body: { linkToken: stranger, password: PASSWORD },
      path: "/google",
      sessionToken: other.token,
    });

    expect(strangerOwn.status).toBe(200);

    built.clock.now += 11 * 60 * 1000;

    const expired = await call(built, {
      body: { linkToken: mine, password: PASSWORD },
      path: "/google",
      sessionToken: account.token,
    });

    expect(expired.status).toBe(404);
    expect(await identitiesOf(account.id)).toHaveLength(0);
  });

  test("a link of the sign-in kind is no link of the settings", async () => {
    const built = build();
    const account = await createAccount(built);
    const linkToken = built.pendingLinkStore.issue({
      accountId: account.id,
      email: account.email,
      kind: "sign-in",
      subject: `sub-${crypto.randomUUID()}`,
    });
    const response = await call(built, {
      body: { linkToken, password: PASSWORD },
      path: "/google",
      sessionToken: account.token,
    });

    expect(response.status).toBe(404);
  });

  test("a Google account held by another account is 409 identity-taken, at pending and when raced", async () => {
    const built = build();
    const holder = await createAccount(built);
    const account = await createAccount(built);
    const user = uniqueUser();

    // Raced: the pending link exists, then another account takes the subject.
    const linkToken = await pendingToken(built, account, user);

    await identityRepository.create({
      email: user.email,
      provider: "google",
      subject: user.sub,
      userId: holder.id,
    });

    const raced = await call(built, {
      body: { linkToken, password: PASSWORD },
      path: "/google",
      sessionToken: account.token,
    });

    expect(raced.status).toBe(409);
    expect(await raced.json()).toMatchObject({ code: "identity-taken" });
    expect(await identitiesOf(account.id)).toHaveLength(0);

    // The refusal spent the link.
    const again = await call(built, {
      body: { linkToken, password: PASSWORD },
      path: "/google",
      sessionToken: account.token,
    });

    expect(again.status).toBe(404);

    // At pending the answer is known at once.
    const early = await startPending(built, account, user);

    expect(early.status).toBe(409);
    expect(await early.json()).toMatchObject({ code: "identity-taken" });
  });

  test("an account with a Google identity is 409 already-linked, at pending and when raced", async () => {
    const built = build();
    const account = await createAccount(built);
    const linkToken = await pendingToken(built, account, uniqueUser());
    const first = uniqueUser();

    await identityRepository.create({
      email: first.email,
      provider: "google",
      subject: first.sub,
      userId: account.id,
    });

    const raced = await call(built, {
      body: { linkToken, password: PASSWORD },
      path: "/google",
      sessionToken: account.token,
    });

    expect(raced.status).toBe(409);
    expect(await raced.json()).toMatchObject({ code: "already-linked" });

    const early = await startPending(built, account, uniqueUser());

    expect(early.status).toBe(409);
    expect(await early.json()).toMatchObject({ code: "already-linked" });
    expect(await identitiesOf(account.id)).toHaveLength(1);
  });

  test("an account with no password is 409 password-required before the link is read; nothing is written", async () => {
    const built = build();
    const account = await createAccount(built, { password: false });
    const linkToken = await pendingToken(built, account, uniqueUser());

    built.verify.mockClear();

    const response = await call(built, {
      body: { linkToken, password: "anything" },
      path: "/google",
      sessionToken: account.token,
    });

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "password-required" });
    expect(await identitiesOf(account.id)).toHaveLength(0);
    expect(built.verify).not.toHaveBeenCalled();
  });

  test("the password bucket: the sixth try in 15 minutes is 429 with Retry-After; 413 and 422 come before it", async () => {
    const built = build();
    const account = await createAccount(built);
    const linkToken = token.generate();

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const response = await call(built, {
        body: { linkToken, password: PASSWORD },
        path: "/google",
        sessionToken: account.token,
      });

      expect(response.status).toBe(404);
    }

    const limited = await call(built, {
      body: { linkToken, password: PASSWORD },
      path: "/google",
      sessionToken: account.token,
    });

    expect(limited.status).toBe(429);
    expect(limited.headers.get("Retry-After")).not.toBeNull();

    const invalid = await call(built, {
      body: { linkToken: "short", password: PASSWORD },
      path: "/google",
      sessionToken: account.token,
    });
    const tooLarge = await call(built, {
      body: JSON.stringify({ linkToken, password: "x".repeat(5000) }),
      path: "/google",
      sessionToken: account.token,
    });

    expect(invalid.status).toBe(422);
    expect(tooLarge.status).toBe(413);
  });

  test("422 for a body off the schema, 401 without a session", async () => {
    const built = build();
    const account = await createAccount(built);

    for (const body of [
      {},
      { code: "c", codeVerifier: "short", nonce: "n" },
      "not json",
    ]) {
      const response = await call(built, {
        body,
        path: "/google/pending",
        sessionToken: account.token,
      });

      expect(response.status).toBe(422);
    }

    expect(
      (await call(built, { body: {}, path: "/google/pending" })).status,
    ).toBe(401);
  });
});

describe("POST /account/google/disconnect", () => {
  test("the right password: no identity, other sessions ended and told, this one kept, the google-unlinked mail", async () => {
    const built = build();
    const account = await createAccount(built);
    const user = uniqueUser();

    await identityRepository.create({
      email: user.email,
      provider: "google",
      subject: user.sub,
      userId: account.id,
    });

    const other = await built.sessionService.create(account.id);
    const otherHash = token.hash(other.token);
    const response = await call(built, {
      body: { password: PASSWORD },
      path: "/google/disconnect",
      sessionToken: account.token,
    });

    expect(response.status).toBe(204);
    expect(await identitiesOf(account.id)).toHaveLength(0);
    expect((await sessionsOf(account.id)).map((row) => row.tokenHash)).toEqual([
      token.hash(account.token),
    ]);
    expect(built.revoked).toEqual([otherHash]);
    await Bun.sleep(20);

    const mails = built.box.findByKind("google-unlinked");

    expect(mails).toHaveLength(1);
    expect(mails[0]?.to).toBe(account.email);
    expect(mails[0]?.text).not.toContain(user.email);
    expect(mails[0]?.text).toContain("g***@example.com");
  });

  test("a failure after the session revoke rolls the whole disconnect back: the identity stays and no session is ended", async () => {
    const built = build();
    const account = await createAccount(built);
    const user = uniqueUser();

    await identityRepository.create({
      email: user.email,
      provider: "google",
      subject: user.sub,
      userId: account.id,
    });
    await built.sessionService.create(account.id);

    // Runs the real revoke with the caller's executor, then fails: only a
    // revoke inside the disconnect's transaction is undone by that.
    const realRevoke = built.sessionService.revokeOthersOfUser.bind(
      built.sessionService,
    );
    const revoke = spyOn(
      built.sessionService,
      "revokeOthersOfUser",
    ).mockImplementation(async (...args) => {
      await realRevoke(...args);

      throw new Error("revoke failed after deleting");
    });
    const response = await call(built, {
      body: { password: PASSWORD },
      path: "/google/disconnect",
      sessionToken: account.token,
    });

    expect(revoke).toHaveBeenCalledTimes(1);
    expect(response.status).toBe(500);
    expect(await identitiesOf(account.id)).toHaveLength(1);
    expect(await sessionsOf(account.id)).toHaveLength(2);
    expect(built.revoked).toEqual([]);
    await Bun.sleep(20);
    expect(built.box.sent).toHaveLength(0);
  });

  test("a wrong password is 403 wrong-password and changes nothing", async () => {
    const built = build();
    const account = await createAccount(built);
    const user = uniqueUser();

    await identityRepository.create({
      email: user.email,
      provider: "google",
      subject: user.sub,
      userId: account.id,
    });
    await built.sessionService.create(account.id);

    const response = await call(built, {
      body: { password: "not-the-password" },
      path: "/google/disconnect",
      sessionToken: account.token,
    });

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "wrong-password" });
    expect(await identitiesOf(account.id)).toHaveLength(1);
    expect(await sessionsOf(account.id)).toHaveLength(2);
    expect(built.revoked).toEqual([]);
    expect(built.box.sent).toHaveLength(0);
  });

  test("an account with no password is 409 password-required: nothing written, verify not called", async () => {
    const built = build();
    const account = await createAccount(built, { password: false });
    const user = uniqueUser();

    await identityRepository.create({
      email: user.email,
      provider: "google",
      subject: user.sub,
      userId: account.id,
    });
    await built.sessionService.create(account.id);
    built.verify.mockClear();

    const response = await call(built, {
      body: { password: "anything" },
      path: "/google/disconnect",
      sessionToken: account.token,
    });

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "password-required" });
    expect(await identitiesOf(account.id)).toHaveLength(1);
    expect(await sessionsOf(account.id)).toHaveLength(2);
    expect(built.verify).not.toHaveBeenCalled();
  });

  test("an account with no identity is 409 not-linked", async () => {
    const built = build();
    const account = await createAccount(built);
    const response = await call(built, {
      body: { password: PASSWORD },
      path: "/google/disconnect",
      sessionToken: account.token,
    });

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "not-linked" });
  });
});

describe("Set a password", () => {
  test("an account with no password: a token, the password-setup mail with the link; the reset confirmation sets the password and ends every session", async () => {
    const built = build();
    const account = await createAccount(built, { password: false });
    const second = await built.sessionService.create(account.id);
    const response = await call(built, {
      path: "/password/setup",
      sessionToken: account.token,
    });

    expect(response.status).toBe(202);
    expect(await response.json()).toMatchObject({
      message: expect.any(String),
    });
    expect(await resetTokensOf(account.id)).toHaveLength(1);
    await Bun.sleep(20);

    const [mail] = built.box.findByKind("password-setup");

    expect(built.box.sent).toHaveLength(1);
    expect(mail?.to).toBe(account.email);
    expect(mail?.subject).toBe("Set a password for your Driftless account");

    const link = /(http:\/\/\S+#token=\S+)/.exec(mail?.text ?? "")?.[1] ?? "";

    expect(link).toStartWith(`${FRONTEND_ORIGIN}/reset-password#token=`);

    const resetToken = link.split("#token=")[1] ?? "";
    const confirm = await serverApp.app.request(
      "/auth/password-reset/confirm",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "X-Driftless-Client-Address": `10.1.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`,
        },
        body: JSON.stringify({ password: "babbage42", token: resetToken }),
      },
    );

    expect(confirm.status).toBe(204);
    expect(await sessionsOf(account.id)).toHaveLength(0);
    expect(second.token).not.toBe("");

    const signIn = await serverApp.app.request("/auth/sign-in", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "X-Driftless-Client-Address": `10.2.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`,
      },
      body: JSON.stringify({ email: account.email, password: "babbage42" }),
    });

    expect(signIn.status).toBe(200);
  });

  test("an empty body, {} and a missing body are alike; anything else is 422", async () => {
    const built = build();
    const account = await createAccount(built, { password: false });

    expect(
      (
        await call(built, {
          body: {},
          path: "/password/setup",
          sessionToken: account.token,
        })
      ).status,
    ).toBe(202);
    expect(
      (
        await call(built, {
          body: { x: 1 },
          path: "/password/setup",
          sessionToken: account.token,
        })
      ).status,
    ).toBe(422);
    expect(
      (
        await call(built, {
          body: "nope",
          path: "/password/setup",
          sessionToken: account.token,
        })
      ).status,
    ).toBe(422);
    expect((await call(built, { path: "/password/setup" })).status).toBe(401);
  });

  test("an account with a password is 409 password-already-set: no token, no mail", async () => {
    const built = build();
    const account = await createAccount(built);
    const response = await call(built, {
      path: "/password/setup",
      sessionToken: account.token,
    });

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      code: "password-already-set",
    });
    expect(await resetTokensOf(account.id)).toHaveLength(0);
    expect(built.box.sent).toHaveLength(0);
  });

  test("the fourth request in an hour is 429 with Retry-After; the earlier link stays", async () => {
    const built = build();
    const account = await createAccount(built, { password: false });

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const response = await call(built, {
        path: "/password/setup",
        sessionToken: account.token,
      });

      expect(response.status).toBe(202);
    }

    const [kept] = await resetTokensOf(account.id);
    const limited = await call(built, {
      path: "/password/setup",
      sessionToken: account.token,
    });

    expect(limited.status).toBe(429);
    expect(limited.headers.get("Retry-After")).not.toBeNull();
    expect((await resetTokensOf(account.id)).map((row) => row.id)).toEqual([
      kept?.id ?? "",
    ]);
  });

  test("the anonymous reset request of an account with no password sends the password-setup wording, the same 202", async () => {
    const account = await createAccount(build(), { password: false });
    const sent = (mailer as InMemoryMailer).sent;
    const before = sent.length;
    const response = await serverApp.app.request(
      "/auth/password-reset/request",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "X-Driftless-Client-Address": `10.3.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`,
        },
        body: JSON.stringify({ email: account.email }),
      },
    );

    expect(response.status).toBe(202);
    await Bun.sleep(50);

    const mails = sent
      .slice(before)
      .filter((mail) => mail.to === account.email);

    expect(mails.map((mail) => mail.kind)).toEqual(["password-setup"]);
  });
});

describe("the account's other routes with Google", () => {
  test("an email change keeps the identity: the same subject signs in to the same account", async () => {
    const built = build();
    const account = await createAccount(built);
    const user = uniqueUser();

    await identityRepository.create({
      email: user.email,
      provider: "google",
      subject: user.sub,
      userId: account.id,
    });

    const newEmail = uniqueEmail();
    const changed = await call(built, {
      body: { email: newEmail, password: PASSWORD },
      path: "/email",
      sessionToken: account.token,
    });

    expect(changed.status).toBe(200);
    expect(await identitiesOf(account.id)).toHaveLength(1);

    provider.setUser(user);

    const start = await built.oidc.buildAuthorizationUrl();
    const { code } = await provider.authorize(start.url);
    const signIn = await built.app.request("/auth/google", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "X-Driftless-Client-Address": "10.4.0.1",
      },
      body: JSON.stringify({
        code,
        codeVerifier: start.codeVerifier,
        nonce: start.nonce,
      }),
    });
    const body = (await signIn.json()) as { user: { id: string } };

    expect(signIn.status).toBe(200);
    expect(body.user.id).toBe(account.id);
  });

  test("an account with no password: email change, deletion and password change are 409 password-required and write nothing", async () => {
    const built = build();
    const account = await createAccount(built, { password: false });

    built.verify.mockClear();

    for (const [path, body] of [
      ["/email", { email: uniqueEmail(), password: "anything" }],
      ["/delete", { email: account.email, password: "anything" }],
      ["/password", { currentPassword: "x", newPassword: "babbage42" }],
    ] as const) {
      const response = await call(built, {
        body,
        path,
        sessionToken: account.token,
      });

      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({
        code: "password-required",
      });
    }

    const [row] = await database.client
      .select({ email: userModel.email, hash: userModel.passwordHash })
      .from(userModel)
      .where(eq(userModel.id, account.id));

    expect(row).toEqual({ email: account.email, hash: null });
    expect(built.verify).not.toHaveBeenCalled();
  });
});

describe("logs", () => {
  test("a whole flow logs no code, token, subject, address or name", async () => {
    const warn = quietWarn;
    const error = spyOn(console, "error").mockImplementation(() => {});
    const built = build();
    const account = await createAccount(built);
    const user = uniqueUser();
    const flow = await getCode(built, user);

    const pending = await call(built, {
      body: flow,
      path: "/google/pending",
      sessionToken: account.token,
    });
    const { linkToken } = (await pending.json()) as { linkToken: string };

    await call(built, {
      body: { linkToken, password: "wrong" },
      path: "/google",
      sessionToken: account.token,
    });
    await call(built, {
      body: { linkToken, password: PASSWORD },
      path: "/google",
      sessionToken: account.token,
    });
    provider.setRejection("bad-signature");
    await startPending(built, account, uniqueUser());
    await call(built, {
      body: { password: PASSWORD },
      path: "/google/disconnect",
      sessionToken: account.token,
    });

    const logged = JSON.stringify([
      ...(warn?.mock.calls ?? []),
      ...error.mock.calls,
    ]);

    error.mockRestore();

    for (const secret of [
      flow.code,
      flow.codeVerifier,
      flow.nonce,
      linkToken,
      user.sub,
      user.email,
      "Grace Hopper",
      account.email,
      account.token,
    ]) {
      expect(logged).not.toContain(secret);
    }
  });
});
