import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  AuthForwardedHeader,
  COLLABORATION_FRAGMENT_NAME,
  COLLABORATION_PROTOCOL_VERSION,
  CollaborationCloseCode,
  collaborationTicketResponseValidationSchema,
  CollaborationYjsMessageType,
  documentContentToYXmlFragment,
  documentContentValidationSchema,
  documentResponseValidationSchema,
  encodeCollaborationState,
  getDocumentSchemaVersion,
  sanitizeDocumentContent,
} from "@shared/index";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  test,
} from "bun:test";
import { eq } from "drizzle-orm";
import * as decoding from "lib0/decoding";
import postgres from "postgres";
import { WebsocketProvider } from "y-websocket";
import * as Y from "yjs";
import { z } from "zod";
import { userIdentityModel } from "./user-identity.model";
import { config } from "~/libs/packages/config/config";
import { database } from "~/libs/packages/database/database";
import {
  createFakeOidcProvider,
  type FakeOidcProvider,
  type FakeOidcRejection,
} from "~/libs/packages/fake-oidc-provider/fake-oidc-provider";
import {
  deleteTestUsers,
  LOCK_WAIT_TIMEOUT_MS,
} from "~/libs/test-helpers/test-helpers";
import { userModel } from "~/packages/users/user.model";

// Ticket google-sign-in/07: the Google epic (ADR-0026) on the real system.
// Every test talks HTTP, and where a connection matters websocket, to a
// separate backend process (`bun run src/index.ts` on driftless_test, an
// ATTACHMENTS_DIR of its own) whose OpenID provider is the fake one of
// ticket 02, listening in this process on 127.0.0.1, and whose mailer is the
// real SMTP one pointed at Mailpit (`docker compose up -d`). The calls are
// the ones the frontend's route handlers make: `authorization`, the provider's
// authorization page, then `POST /auth/google`. A second backend process has
// no GOOGLE_* at all.
//
// At the end every mail of the run is checked (one recipient, the account's
// own address, no Google address in full, no name), and so is everything the
// backend processes printed (no code, token, subject, address or name).

const BACKEND_DIRECTORY = `${import.meta.dir}/../../..`;
const ORIGIN = config.collaboration.frontendOrigin;
const MAILPIT = Bun.env["MAILPIT_URL"] ?? "http://127.0.0.1:8025";
const MAILPIT_SMTP_PORT = Bun.env["MAILPIT_SMTP_PORT"] ?? "1025";
const RUN = crypto.randomUUID().slice(0, 8);
const ADDRESS_PREFIX = `google-sign-in-process-${RUN}-`;
const PASSWORD = "lovelace1";
const NEW_PASSWORD = "babbage-engine-2";
const WAIT = 10_000;
const QUIET = 1500;
const TEST_TIMEOUT = 60_000;
// The same locks, in the same order, as account-process.test.ts: a starting
// backend purges and sweeps every old row of the shared driftless_test.
const START_LOCK_KEYS = [5_005_004, 5_005_003, 5_005_002];

const userIds: string[] = [];
const connections: WebsocketProvider[] = [];
// Addresses that may receive mail (each account's own).
const recipients = new Set<string>();
// Everything that must be in no mail and no log line of this run: names,
// Google subjects and addresses, codes, nonces, link tokens.
const secrets = new Set<string>();
// Every address of the run.
const addresses = new Set<string>();

class OriginWebSocket extends WebSocket {
  public constructor(url: string | URL) {
    super(url, { headers: { Origin: ORIGIN } });
  }
}

const freePort = (): number => {
  const probe = Bun.serve({ port: 0, fetch: () => new Response("") });
  const { port } = probe;

  void probe.stop(true);

  if (port === undefined) throw new Error("No free port.");

  return port;
};

const waitFor = async (
  condition: () => boolean | Promise<boolean>,
  timeout = WAIT,
): Promise<void> => {
  const deadline = Date.now() + timeout;

  while (!(await condition())) {
    if (Date.now() > deadline) throw new Error("Timed out waiting.");

    await Bun.sleep(25);
  }
};

const lockConnection = postgres(config.database.url, {
  max: 1,
  onnotice: () => {},
});

let provider: FakeOidcProvider;

class Backend {
  public readonly port = freePort();

  public directory = "";

  public output = "";

  private process: ReturnType<typeof Bun.spawn> | null = null;

  private readers: Promise<void>[] = [];

  public constructor(private readonly isGoogleOn: boolean) {}

  public get base(): string {
    return `http://127.0.0.1:${this.port}`;
  }

  public async start(): Promise<void> {
    this.directory = await mkdtemp(join(tmpdir(), "google-sign-in-process-"));

    for (const key of START_LOCK_KEYS) {
      await lockConnection`SELECT pg_advisory_lock(${key})`;
    }

    try {
      const running = Bun.spawn(["bun", "run", "src/index.ts"], {
        cwd: BACKEND_DIRECTORY,
        env: {
          ...Bun.env,
          ATTACHMENTS_DIR: this.directory,
          DATABASE_URL: Bun.env["TEST_DATABASE_URL"] ?? "",
          FRONTEND_ORIGIN: ORIGIN,
          GOOGLE_CLIENT_ID: this.isGoogleOn ? provider.clientId : "",
          GOOGLE_CLIENT_SECRET: this.isGoogleOn ? provider.clientSecret : "",
          GOOGLE_ISSUER: this.isGoogleOn ? provider.issuer : "",
          // Not "test": under it the mailer barrel picks the in-memory
          // mailer. The database is still driftless_test.
          NODE_ENV: "development",
          PORT: String(this.port),
          SMTP_HOST: "127.0.0.1",
          SMTP_PORT: MAILPIT_SMTP_PORT,
        },
        stderr: "pipe",
        stdout: "pipe",
      });

      this.process = running;

      for (const stream of [running.stdout, running.stderr]) {
        this.readers.push(
          (async () => {
            for await (const chunk of stream) {
              this.output += new TextDecoder().decode(chunk);
            }
          })(),
        );
      }

      await waitFor(async () => {
        try {
          await fetch(`${this.base}/auth/me`);

          return true;
        } catch {
          return false;
        }
      }, 30_000);
    } finally {
      for (const key of START_LOCK_KEYS.toReversed()) {
        await lockConnection`SELECT pg_advisory_unlock(${key})`;
      }
    }
  }

  public async stop(): Promise<void> {
    const running = this.process;

    this.process = null;

    if (running !== null) {
      running.kill("SIGTERM");
      await running.exited;
      await Promise.all(this.readers);
    }

    if (this.directory !== "") {
      await rm(this.directory, { force: true, recursive: true });
    }
  }

  public wsUrl(): string {
    return `ws://127.0.0.1:${this.port}/collaboration/yjs`;
  }
}

let backend: Backend;
let backendOff: Backend;

// ----- Mailpit -----

const mailSearchSchema = z.object({
  messages: z.array(z.object({ ID: z.string() })),
});
const mailMessageSchema = z.object({
  To: z.array(z.object({ Address: z.string() })),
  Cc: z.array(z.object({ Address: z.string() })).nullable(),
  Bcc: z.array(z.object({ Address: z.string() })).nullable(),
  Subject: z.string(),
  Text: z.string(),
});

type Mail = z.infer<typeof mailMessageSchema>;

const searchMail = async (query: string): Promise<{ ID: string }[]> => {
  const url = new URL("/api/v1/search", MAILPIT);

  url.searchParams.set("query", query);
  url.searchParams.set("limit", "500");

  const response = await fetch(url);

  expect(response.status).toBe(200);

  return mailSearchSchema.parse(await response.json()).messages;
};

const readMail = async (id: string): Promise<Mail> => {
  const response = await fetch(new URL(`/api/v1/message/${id}`, MAILPIT));

  expect(response.status).toBe(200);

  return mailMessageSchema.parse(await response.json());
};

const mailsTo = async (address: string): Promise<Mail[]> => {
  const found = await searchMail(`to:"${address}"`);
  const mails = await Promise.all(found.map(({ ID }) => readMail(ID)));

  return mails.filter(({ To }) => To.some((to) => to.Address === address));
};

const waitMails = async (
  address: string,
  subject: string,
  count = 1,
): Promise<Mail[]> => {
  let mails: Mail[] = [];

  await waitFor(async () => {
    mails = (await mailsTo(address)).filter((mail) => mail.Subject === subject);

    return mails.length >= count;
  });

  return mails;
};

const countMails = async (address: string, subject: string): Promise<number> =>
  (await mailsTo(address)).filter((mail) => mail.Subject === subject).length;

const Subject = {
  GOOGLE_LINKED: "Google was connected to your Driftless account",
  GOOGLE_UNLINKED: "Google was disconnected from your Driftless account",
  PASSWORD_CHANGED: "Your password was changed",
  PASSWORD_RESET: "Reset your Driftless password",
  PASSWORD_SETUP: "Set a password for your Driftless account",
} as const;

// The token of the link in a reset or setup mail. It is the mail's own, so
// it is not added to the secrets that no mail may carry.
const tokenOfLink = (mail: Mail | undefined): string => {
  const match = new RegExp(
    `${ORIGIN.replaceAll(".", "\\.")}/reset-password#token=([A-Za-z0-9_-]{43})`,
  ).exec(mail?.Text ?? "");

  if (match?.[1] === undefined) throw new Error("No link in the mail.");

  return match[1];
};

// ----- the backend's API -----

type User = {
  email: string;
  fullName: string;
  id: string;
  token: string;
};

const call = async (
  method: "DELETE" | "GET" | "PATCH" | "POST" | "PUT",
  path: string,
  token?: string,
  body?: unknown,
  headers: Record<string, string> = {},
  target: Backend = backend,
): Promise<Response> =>
  await fetch(`${target.base}${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      // Each call its own client address: the limiters' per-address
      // buckets never meet across tests (the limiter tests pass their own).
      [AuthForwardedHeader.CLIENT_ADDRESS]: crypto.randomUUID(),
      ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
      ...headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

const sessionAnswer = z.object({
  user: z.object({ id: z.guid() }),
  session: z.object({ token: z.string() }),
});

const newAddress = (label: string): string => {
  const address = `${ADDRESS_PREFIX}${label}-${crypto.randomUUID()}@example.com`;

  addresses.add(address);
  secrets.add(address);

  return address;
};

const signUp = async (label: string): Promise<User> => {
  const email = newAddress(label);
  const fullName = `${label} ${crypto.randomUUID().slice(0, 8)}`;
  const response = await call("POST", "/auth/sign-up", undefined, {
    fullName,
    email,
    password: PASSWORD,
    hasAcceptedTerms: true,
  });

  expect(response.status).toBe(200);

  const body = sessionAnswer.parse(await response.json());

  userIds.push(body.user.id);
  recipients.add(email);
  secrets.add(fullName);

  return { email, fullName, id: body.user.id, token: body.session.token };
};

const signedIn = async (email: string, password: string): Promise<string> => {
  const response = await call("POST", "/auth/sign-in", undefined, {
    email,
    password,
  });

  expect(response.status).toBe(200);

  return sessionAnswer.parse(await response.json()).session.token;
};

const meStatus = async (token: string): Promise<number> =>
  (await call("GET", "/auth/me", token)).status;

const createDocument = async (token: string): Promise<string> => {
  const doc = new Y.Doc();

  documentContentToYXmlFragment(
    sanitizeDocumentContent(
      documentContentValidationSchema.parse({
        type: "doc",
        content: [
          {
            type: "heading",
            attrs: { level: 1 },
            content: [{ type: "text", text: "Process" }],
          },
          { type: "paragraph" },
        ],
      }),
    ),
    doc.getXmlFragment(COLLABORATION_FRAGMENT_NAME),
  );

  const response = await call("POST", "/documents", token, {
    state: encodeCollaborationState(Y.encodeStateAsUpdate(doc)),
  });

  expect(response.status).toBe(201);

  return documentResponseValidationSchema.parse(await response.json()).id;
};

type Client = { closes: number[]; provider: WebsocketProvider };

const connect = async (documentId: string, token: string): Promise<Client> => {
  const response = await call(
    "POST",
    `/documents/${documentId}/collaboration-ticket`,
    token,
    {
      schemaVersion: getDocumentSchemaVersion(),
      protocolVersion: COLLABORATION_PROTOCOL_VERSION,
    },
  );

  expect(response.status).toBe(200);

  const ticket = collaborationTicketResponseValidationSchema.parse(
    await response.json(),
  );
  const websocket = new WebsocketProvider(
    backend.wsUrl(),
    documentId,
    new Y.Doc(),
    {
      WebSocketPolyfill: OriginWebSocket,
      disableBc: true,
      params: { ticket: ticket.ticket },
      shouldReconnect: () => false,
    },
  );
  const client: Client = { closes: [], provider: websocket };

  websocket.messageHandlers[CollaborationYjsMessageType.ACK] = (
    _encoder,
    decoder,
  ) => {
    decoding.readVarUint8Array(decoder);
  };
  websocket.messageHandlers[CollaborationYjsMessageType.COMMENTS] = (
    _encoder,
    decoder,
  ) => {
    decoding.readVarString(decoder);
    decoding.readVarUint(decoder);
    decoding.readVarUint(decoder);
  };
  websocket.on("connection-close", (event) => {
    if (event !== null) client.closes.push(event.code);
  });
  connections.push(websocket);
  await waitFor(() => websocket.synced);

  return client;
};

const waitClose = async (client: Client, code: number): Promise<void> => {
  await waitFor(() => client.closes.includes(code));
};

// ----- the Google flow, as the route handlers of Next make it -----

type GoogleUser = {
  email: string;
  email_verified?: boolean;
  name: string;
  sub: string;
};

const newGoogleUser = (
  label: string,
  overrides: Partial<GoogleUser> = {},
): GoogleUser => {
  const user = {
    email: newAddress(`g-${label}`),
    name: `Gname ${label} ${crypto.randomUUID().slice(0, 8)}`,
    sub: `sub-${RUN}-${label}-${crypto.randomUUID()}`,
    ...overrides,
  };

  secrets.add(user.sub);
  secrets.add(user.name);
  secrets.add(user.email);

  return user;
};

const startSchema = z.object({
  url: z.string(),
  state: z.string(),
  nonce: z.string(),
  codeVerifier: z.string(),
});

const authorization = async (): Promise<z.infer<typeof startSchema>> => {
  const response = await call(
    "POST",
    "/auth/google/authorization",
    undefined,
    {},
  );

  expect(response.status).toBe(200);

  const start = startSchema.parse(await response.json());

  secrets.add(start.state);
  secrets.add(start.nonce);
  secrets.add(start.codeVerifier);

  return start;
};

type Exchange = { code: string; codeVerifier: string; nonce: string };

// authorization, then the provider's page for `user`: what the browser does.
const authorize = async (
  user: GoogleUser,
  rejection: FakeOidcRejection | null = null,
): Promise<Exchange> => {
  const start = await authorization();

  provider.setUser({
    email: user.email,
    email_verified: user.email_verified ?? true,
    name: user.name,
    sub: user.sub,
  });
  provider.setRejection(rejection);

  const result = await provider.authorize(start.url);

  expect(result.error).toBeNull();
  expect(result.state).toBe(start.state);

  if (result.code === null) throw new Error("No code.");

  secrets.add(result.code);

  return {
    code: result.code,
    codeVerifier: start.codeVerifier,
    nonce: start.nonce,
  };
};

const googleSignIn = async (
  user: GoogleUser,
  rejection: FakeOidcRejection | null = null,
): Promise<Response> => {
  const exchange = await authorize(user, rejection);

  return await call("POST", "/auth/google", undefined, exchange);
};

// A new account made by Google (201, no password).
const registeredGoogle = async (
  user: GoogleUser,
): Promise<{ id: string; token: string }> => {
  const response = await googleSignIn(user);

  expect(response.status).toBe(201);

  const body = sessionAnswer.parse(await response.json());

  userIds.push(body.user.id);
  recipients.add(user.email);

  return { id: body.user.id, token: body.session.token };
};

const linkRequired = async (
  user: GoogleUser,
): Promise<{ email: string; linkToken: string }> => {
  const response = await googleSignIn(user);

  expect(response.status).toBe(409);

  const body = z
    .object({
      code: z.literal("link-required"),
      email: z.string(),
      linkToken: z.string(),
    })
    .parse(await response.json());

  secrets.add(body.linkToken);

  return body;
};

const pending = async (
  token: string,
  user: GoogleUser,
): Promise<{ linkToken: string }> => {
  const response = await call(
    "POST",
    "/account/google/pending",
    token,
    await authorize(user),
  );

  expect(response.status).toBe(200);

  const body = z.object({ linkToken: z.string() }).parse(await response.json());

  secrets.add(body.linkToken);

  return body;
};

const identityRows = async (
  filter: { subject: string } | { userId: string },
): Promise<{ email: string; userId: string }[]> =>
  await database.client
    .select({
      email: userIdentityModel.email,
      userId: userIdentityModel.userId,
    })
    .from(userIdentityModel)
    .where(
      "subject" in filter
        ? eq(userIdentityModel.subject, filter.subject)
        : eq(userIdentityModel.userId, filter.userId),
    );

const usersWithEmail = async (email: string): Promise<string[]> =>
  (
    await database.client
      .select({ id: userModel.id })
      .from(userModel)
      .where(eq(userModel.email, email))
  ).map(({ id }) => id);

const codeOf = async (response: Response): Promise<string | undefined> =>
  z.object({ code: z.string().optional() }).parse(await response.json()).code;

const INVALID_CREDENTIALS = { message: "Invalid email or password" };

// ----- lifecycle -----

beforeAll(async () => {
  const info = await fetch(new URL("/api/v1/info", MAILPIT)).catch(() => null);

  if (info?.status !== 200) {
    throw new Error(
      `Mailpit does not answer at ${MAILPIT}: run \`docker compose up -d\`.`,
    );
  }

  provider = await createFakeOidcProvider();
  backend = new Backend(true);
  backendOff = new Backend(false);
  await backend.start();
  await backendOff.start();
}, LOCK_WAIT_TIMEOUT_MS);

afterEach(async () => {
  for (const connection of connections.splice(0)) connection.destroy();

  provider.setRejection(null);

  const ids = userIds.splice(0);

  if (ids.length > 0) {
    await deleteTestUsers(ids);
  }
});

afterAll(async () => {
  try {
    const found = await searchMail(`to:${ADDRESS_PREFIX}`);
    const mails = await Promise.all(found.map(({ ID }) => readMail(ID)));

    expect(mails.length).toBeGreaterThan(0);

    for (const mail of mails) {
      expect(mail.To).toHaveLength(1);
      expect(mail.Cc ?? []).toEqual([]);
      expect(mail.Bcc ?? []).toEqual([]);
      expect(recipients.has(mail.To[0]?.Address ?? "")).toBe(true);

      for (const secret of secrets) {
        expect(mail.Text).not.toContain(secret);
        expect(mail.Subject).not.toContain(secret);
      }
    }
  } finally {
    await backend.stop();
    await backendOff.stop();
    provider.stop();
    await lockConnection.end();
  }

  // What the processes printed: events and reasons only (and the capture
  // works: the refused tokens of the run left their events).
  expect(backend.output).toContain("id-token-rejected");

  for (const output of [backend.output, backendOff.output]) {
    for (const secret of secrets) {
      expect(output).not.toContain(secret);
    }
  }
});

// ----- tests -----

describe("Google off", () => {
  test(
    "without GOOGLE_* GET /auth/google says enabled false and every other Google route is 404",
    async () => {
      const off = async (
        method: "GET" | "POST",
        path: string,
        body?: unknown,
      ): Promise<Response> =>
        await call(method, path, undefined, body, {}, backendOff);
      const enabled = await off("GET", "/auth/google");

      expect(enabled.status).toBe(200);
      expect(await enabled.json()).toEqual({ enabled: false });
      expect(await (await call("GET", "/auth/google")).json()).toEqual({
        enabled: true,
      });

      for (const path of [
        "/auth/google/authorization",
        "/auth/google",
        "/auth/google/link",
        "/account/google",
        "/account/google/pending",
        "/account/google/disconnect",
      ]) {
        expect((await off("POST", path, {})).status).toBe(404);
      }

      expect((await off("GET", "/account/google")).status).toBe(404);
    },
    TEST_TIMEOUT,
  );
});

describe("sign in and sign up", () => {
  test(
    "a new address makes an account with no password (201); the same subject signs in (200) after the account's address changed",
    async () => {
      const user = newGoogleUser("new");
      const created = await registeredGoogle(user);
      const me = z
        .object({ user: z.object({ hasPassword: z.boolean() }) })
        .parse(await (await call("GET", "/auth/me", created.token)).json());

      expect(me.user.hasPassword).toBe(false);
      expect(await identityRows({ subject: user.sub })).toEqual([
        { email: user.email, userId: created.id },
      ]);

      // Password sign-in: the 401 of any wrong password.
      const password = await call("POST", "/auth/sign-in", undefined, {
        email: user.email,
        password: PASSWORD,
      });
      const unknown = await call("POST", "/auth/sign-in", undefined, {
        email: newAddress("nobody"),
        password: PASSWORD,
      });

      expect(password.status).toBe(401);
      expect(await password.json()).toEqual(await unknown.json());

      const changed = newAddress("changed");

      await database.client
        .update(userModel)
        .set({ email: changed })
        .where(eq(userModel.id, created.id));

      const again = await googleSignIn(user);

      expect(again.status).toBe(200);
      expect(sessionAnswer.parse(await again.json()).user.id).toBe(created.id);
      expect(await identityRows({ subject: user.sub })).toHaveLength(1);
      expect(await usersWithEmail(user.email)).toEqual([]);
    },
    TEST_TIMEOUT,
  );

  test(
    "a bad nonce, audience, issuer, signature, key, algorithm, expiry or an unverified address is refused with no session and no account",
    async () => {
      const rejections = [
        "wrong-nonce",
        "wrong-aud",
        "wrong-iss",
        "bad-signature",
        "unknown-kid",
        "expired",
        "alg-none",
        "alg-hs256",
        "no-nonce",
      ] as const;

      for (const rejection of rejections) {
        const user = newGoogleUser(rejection);
        const response = await googleSignIn(user, rejection);

        expect(response.status).toBe(401);
        expect(await codeOf(response)).toBe("google-rejected");
        expect(await usersWithEmail(user.email)).toEqual([]);
        expect(await identityRows({ subject: user.sub })).toEqual([]);
      }

      // The client's own nonce is another one than the token's.
      const other = newGoogleUser("nonce");
      const wrongNonce = await call("POST", "/auth/google", undefined, {
        ...(await authorize(other)),
        nonce: "not-the-nonce",
      });

      expect(wrongNonce.status).toBe(401);

      // A wrong PKCE verifier is refused by the provider.
      const wrongVerifier = await call("POST", "/auth/google", undefined, {
        ...(await authorize(other)),
        codeVerifier: "x".repeat(64),
      });

      expect(wrongVerifier.status).toBe(401);
      expect(await usersWithEmail(other.email)).toEqual([]);

      const unverified = newGoogleUser("unverified", {
        email_verified: false,
      });
      const refused = await googleSignIn(unverified);

      expect(refused.status).toBe(422);
      expect(await codeOf(refused)).toBe("email-unverified");
      expect(await usersWithEmail(unverified.email)).toEqual([]);

      // The provider failing is 502, not a session either.
      const down = newGoogleUser("down");
      const unavailable = await googleSignIn(down, "token-unavailable");

      expect(unavailable.status).toBe(502);
      expect(await usersWithEmail(down.email)).toEqual([]);
    },
    TEST_TIMEOUT,
  );
});

describe("a taken address", () => {
  test(
    "is 409 link-required and writes nothing; the link wants the password (401 as sign-in), then signs in and mails the masked Google address; Forgot password? is the ordinary reset",
    async () => {
      const account = await signUp("taken");
      const user = newGoogleUser("taken", { email: account.email });
      const required = await linkRequired(user);

      expect(required.email).toBe(account.email);
      expect(await identityRows({ userId: account.id })).toEqual([]);

      const wrong = await call("POST", "/auth/google/link", undefined, {
        linkToken: required.linkToken,
        password: "not-the-password",
      });

      expect(wrong.status).toBe(401);
      expect(await wrong.json()).toEqual(INVALID_CREDENTIALS);

      // "Forgot password?": the existing reset, with its mail.
      const reset = await call(
        "POST",
        "/auth/password-reset/request",
        undefined,
        { email: account.email },
      );

      expect(reset.status).toBe(202);
      await waitMails(account.email, Subject.PASSWORD_RESET);

      const linked = await call("POST", "/auth/google/link", undefined, {
        linkToken: required.linkToken,
        password: PASSWORD,
      });

      expect(linked.status).toBe(200);
      expect(sessionAnswer.parse(await linked.json()).user.id).toBe(account.id);
      expect(await identityRows({ userId: account.id })).toEqual([
        { email: account.email, userId: account.id },
      ]);

      const [mail] = await waitMails(account.email, Subject.GOOGLE_LINKED);

      expect(mail?.To).toEqual([
        expect.objectContaining({ Address: account.email }),
      ]);
      expect(mail?.Text).toContain("g***@example.com");
      expect(mail?.Text).not.toContain(account.email);

      // The link is spent.
      const spent = await call("POST", "/auth/google/link", undefined, {
        linkToken: required.linkToken,
        password: PASSWORD,
      });

      expect(spent.status).toBe(404);
      expect(await codeOf(spent)).toBe("link-expired");

      // And Google now signs in to the account.
      const again = await googleSignIn(user);

      expect(again.status).toBe(200);
      expect(sessionAnswer.parse(await again.json()).user.id).toBe(account.id);
    },
    TEST_TIMEOUT,
  );

  test(
    "the three refusals of the link: already-linked, account-changed and identity-taken, with nothing written",
    async () => {
      // already-linked at the sign-in: the account has another Google.
      const holder = await signUp("holder");
      const holderPending = await pending(
        holder.token,
        newGoogleUser("holder"),
      );

      expect(
        (
          await call("POST", "/account/google", holder.token, {
            linkToken: holderPending.linkToken,
            password: PASSWORD,
          })
        ).status,
      ).toBe(200);

      const second = newGoogleUser("second", { email: holder.email });
      const refused = await googleSignIn(second);

      expect(refused.status).toBe(409);
      expect(await codeOf(refused)).toBe("already-linked");
      expect(await identityRows({ subject: second.sub })).toEqual([]);

      // already-linked at the link: Google was connected in the meantime.
      const late = await signUp("late");
      const lateUser = newGoogleUser("late", { email: late.email });
      const lateRequired = await linkRequired(lateUser);
      const latePending = await pending(late.token, newGoogleUser("lateother"));

      await call("POST", "/account/google", late.token, {
        linkToken: latePending.linkToken,
        password: PASSWORD,
      });

      const lateLink = await call("POST", "/auth/google/link", undefined, {
        linkToken: lateRequired.linkToken,
        password: PASSWORD,
      });

      expect(lateLink.status).toBe(409);
      expect(await codeOf(lateLink)).toBe("already-linked");
      expect(await identityRows({ subject: lateUser.sub })).toEqual([]);

      // account-changed: the account's address is no longer the link's.
      const moved = await signUp("moved");
      const movedRequired = await linkRequired(
        newGoogleUser("moved", { email: moved.email }),
      );

      await database.client
        .update(userModel)
        .set({ email: newAddress("moved-to") })
        .where(eq(userModel.id, moved.id));

      const movedLink = await call("POST", "/auth/google/link", undefined, {
        linkToken: movedRequired.linkToken,
        password: PASSWORD,
      });

      expect(movedLink.status).toBe(409);
      expect(await codeOf(movedLink)).toBe("account-changed");
      expect(await identityRows({ userId: moved.id })).toEqual([]);

      // identity-taken: the subject was connected to another account in the
      // meantime.
      const first = await signUp("first");
      const other = await signUp("other");
      const shared = newGoogleUser("shared", { email: first.email });
      const sharedRequired = await linkRequired(shared);
      const sharedPending = await pending(other.token, shared);

      expect(
        (
          await call("POST", "/account/google", other.token, {
            linkToken: sharedPending.linkToken,
            password: PASSWORD,
          })
        ).status,
      ).toBe(200);

      const takenLink = await call("POST", "/auth/google/link", undefined, {
        linkToken: sharedRequired.linkToken,
        password: PASSWORD,
      });

      expect(takenLink.status).toBe(409);
      expect(await codeOf(takenLink)).toBe("identity-taken");
      expect(await identityRows({ userId: first.id })).toEqual([]);
      expect(await identityRows({ subject: shared.sub })).toEqual([
        { email: shared.email, userId: other.id },
      ]);
    },
    TEST_TIMEOUT,
  );
});

describe("an account with no password", () => {
  test(
    "refuses the email change, the deletion, the password change and the disconnect with 409 password-required and writes nothing",
    async () => {
      const user = newGoogleUser("nopw");
      const created = await registeredGoogle(user);
      const changes: [string, unknown][] = [
        ["/account/email", { email: newAddress("target"), password: PASSWORD }],
        ["/account/delete", { email: user.email, password: PASSWORD }],
        [
          "/account/password",
          { currentPassword: PASSWORD, newPassword: NEW_PASSWORD },
        ],
        ["/account/google/disconnect", { password: PASSWORD }],
      ];

      for (const [path, body] of changes) {
        const response = await call("POST", path, created.token, body);

        expect(response.status).toBe(409);
        expect(await codeOf(response)).toBe("password-required");
      }

      expect(await usersWithEmail(user.email)).toEqual([created.id]);
      expect(await identityRows({ userId: created.id })).toHaveLength(1);
      expect(await meStatus(created.token)).toBe(200);
    },
    TEST_TIMEOUT,
  );

  test(
    "Set a password by mail: the link sets it and ends every session (4401); a second request is 409 once it is set",
    async () => {
      const user = newGoogleUser("setup");
      const created = await registeredGoogle(user);
      const documentId = await createDocument(created.token);
      const open = await connect(documentId, created.token);
      const asked = await call(
        "POST",
        "/account/password/setup",
        created.token,
      );

      expect(asked.status).toBe(202);

      const [mail] = await waitMails(user.email, Subject.PASSWORD_SETUP);
      const token = tokenOfLink(mail);
      const confirmed = await call(
        "POST",
        "/auth/password-reset/confirm",
        undefined,
        { token, password: NEW_PASSWORD },
      );

      expect(confirmed.status).toBe(204);
      await waitClose(open, CollaborationCloseCode.SESSION_ENDED);
      expect(await meStatus(created.token)).toBe(401);

      // The link works once.
      expect(
        (
          await call("POST", "/auth/password-reset/confirm", undefined, {
            token,
            password: NEW_PASSWORD,
          })
        ).status,
      ).toBe(400);

      const session = await signedIn(user.email, NEW_PASSWORD);
      const me = z
        .object({ user: z.object({ hasPassword: z.boolean() }) })
        .parse(await (await call("GET", "/auth/me", session)).json());

      expect(me.user.hasPassword).toBe(true);
      await waitMails(user.email, Subject.PASSWORD_CHANGED);

      const again = await call("POST", "/account/password/setup", session);

      expect(again.status).toBe(409);
      expect(await codeOf(again)).toBe("password-already-set");
    },
    TEST_TIMEOUT,
  );
});

describe("Google in the settings", () => {
  test(
    "connects by pending and the password, mails the masked address, then disconnects by the password: the other session is closed (4401), this one lives",
    async () => {
      const account = await signUp("settings");
      const user = newGoogleUser("settings");

      expect(
        await (await call("GET", "/account/google", account.token)).json(),
      ).toEqual({ identity: null, hasPassword: true });

      const { linkToken } = await pending(account.token, user);

      expect(await identityRows({ userId: account.id })).toEqual([]);

      const wrong = await call("POST", "/account/google", account.token, {
        linkToken,
        password: "not-the-password",
      });

      expect(wrong.status).toBe(403);
      expect(await codeOf(wrong)).toBe("wrong-password");

      const linked = await call("POST", "/account/google", account.token, {
        linkToken,
        password: PASSWORD,
      });

      expect(linked.status).toBe(200);
      expect(await identityRows({ userId: account.id })).toEqual([
        { email: user.email, userId: account.id },
      ]);

      const [linkedMail] = await waitMails(
        account.email,
        Subject.GOOGLE_LINKED,
      );

      expect(linkedMail?.Text).toContain("g***@example.com");
      expect(linkedMail?.Text).not.toContain(user.email);

      // The identity signs in to the same account.
      const viaGoogle = await googleSignIn(user);

      expect(viaGoogle.status).toBe(200);
      expect(sessionAnswer.parse(await viaGoogle.json()).user.id).toBe(
        account.id,
      );

      const otherToken = await signedIn(account.email, PASSWORD);
      const documentId = await createDocument(account.token);
      const otherOpen = await connect(documentId, otherToken);
      const currentOpen = await connect(documentId, account.token);
      const refused = await call(
        "POST",
        "/account/google/disconnect",
        account.token,
        { password: "not-the-password" },
      );

      expect(refused.status).toBe(403);
      expect(await identityRows({ userId: account.id })).toHaveLength(1);

      const disconnected = await call(
        "POST",
        "/account/google/disconnect",
        account.token,
        { password: PASSWORD },
      );

      expect(disconnected.status).toBe(204);
      expect(await identityRows({ userId: account.id })).toEqual([]);
      await waitClose(otherOpen, CollaborationCloseCode.SESSION_ENDED);
      expect(await meStatus(otherToken)).toBe(401);
      expect(await meStatus(account.token)).toBe(200);
      expect(currentOpen.closes).toEqual([]);

      const [unlinkedMail] = await waitMails(
        account.email,
        Subject.GOOGLE_UNLINKED,
      );

      expect(unlinkedMail?.Text).toContain("g***@example.com");
      expect(unlinkedMail?.Text).not.toContain(user.email);

      const none = await call(
        "POST",
        "/account/google/disconnect",
        account.token,
        { password: PASSWORD },
      );

      expect(none.status).toBe(409);
      expect(await codeOf(none)).toBe("not-linked");
    },
    TEST_TIMEOUT,
  );

  test(
    "deleting the account deletes its Google identity",
    async () => {
      const account = await signUp("delete");
      const user = newGoogleUser("delete");
      const { linkToken } = await pending(account.token, user);

      expect(
        (
          await call("POST", "/account/google", account.token, {
            linkToken,
            password: PASSWORD,
          })
        ).status,
      ).toBe(200);
      expect(await identityRows({ subject: user.sub })).toHaveLength(1);

      const deleted = await call("POST", "/account/delete", account.token, {
        email: account.email,
        password: PASSWORD,
      });

      expect(deleted.status).toBe(204);
      expect(await identityRows({ subject: user.sub })).toEqual([]);
      expect(await usersWithEmail(account.email)).toEqual([]);
    },
    TEST_TIMEOUT,
  );
});

describe("limiters", () => {
  const retryAfter = (response: Response): void => {
    const value = Number(response.headers.get("retry-after"));

    expect(Number.isInteger(value)).toBe(true);
    expect(value).toBeGreaterThan(0);
  };

  test(
    "429 with Retry-After on authorization, POST /auth/google and link, per client address",
    async () => {
      const authorizationHeader = {
        [AuthForwardedHeader.CLIENT_ADDRESS]: `limit-${RUN}-authorization`,
      };

      for (let index = 0; index < 60; index += 1) {
        expect(
          (
            await call(
              "POST",
              "/auth/google/authorization",
              undefined,
              {},
              authorizationHeader,
            )
          ).status,
        ).toBe(200);
      }

      const limited = await call(
        "POST",
        "/auth/google/authorization",
        undefined,
        {},
        authorizationHeader,
      );

      expect(limited.status).toBe(429);
      retryAfter(limited);

      const signInHeader = {
        [AuthForwardedHeader.CLIENT_ADDRESS]: `limit-${RUN}-sign-in`,
      };
      const garbage = {
        code: "garbage",
        codeVerifier: "v".repeat(64),
        nonce: "n",
      };

      for (let index = 0; index < 20; index += 1) {
        expect(
          (await call("POST", "/auth/google", undefined, garbage, signInHeader))
            .status,
        ).toBe(401);
      }

      const signInLimited = await call(
        "POST",
        "/auth/google",
        undefined,
        garbage,
        signInHeader,
      );

      expect(signInLimited.status).toBe(429);
      retryAfter(signInLimited);

      const linkHeader = {
        [AuthForwardedHeader.CLIENT_ADDRESS]: `limit-${RUN}-link`,
      };
      const link = { linkToken: "a".repeat(43), password: "x" };

      for (let index = 0; index < 20; index += 1) {
        expect(
          (await call("POST", "/auth/google/link", undefined, link, linkHeader))
            .status,
        ).toBe(404);
      }

      const linkLimited = await call(
        "POST",
        "/auth/google/link",
        undefined,
        link,
        linkHeader,
      );

      expect(linkLimited.status).toBe(429);
      retryAfter(linkLimited);
    },
    TEST_TIMEOUT,
  );

  test(
    "429 with Retry-After on /account/google*: pending by the profile bucket, link and disconnect by the shared password bucket",
    async () => {
      const account = await signUp("limits");
      const user = newGoogleUser("limits");
      const { linkToken } = await pending(account.token, user);

      expect(
        (
          await call("POST", "/account/google", account.token, {
            linkToken,
            password: PASSWORD,
          })
        ).status,
      ).toBe(200);

      // The profile bucket: 20 in 15 minutes, one spent by the pending above;
      // an account with Google is 409 before the provider is asked.
      const exchange = { code: "c", codeVerifier: "v".repeat(64), nonce: "n" };

      for (let index = 0; index < 19; index += 1) {
        const response = await call(
          "POST",
          "/account/google/pending",
          account.token,
          exchange,
        );

        expect(response.status).toBe(409);
      }

      const pendingLimited = await call(
        "POST",
        "/account/google/pending",
        account.token,
        exchange,
      );

      expect(pendingLimited.status).toBe(429);
      retryAfter(pendingLimited);

      // The password bucket: 5 in 15 minutes, one spent by the link above.
      for (let index = 0; index < 4; index += 1) {
        expect(
          (
            await call("POST", "/account/google/disconnect", account.token, {
              password: "not-the-password",
            })
          ).status,
        ).toBe(403);
      }

      const disconnectLimited = await call(
        "POST",
        "/account/google/disconnect",
        account.token,
        { password: PASSWORD },
      );

      expect(disconnectLimited.status).toBe(429);
      retryAfter(disconnectLimited);

      const linkLimited = await call("POST", "/account/google", account.token, {
        linkToken: "a".repeat(43),
        password: PASSWORD,
      });

      expect(linkLimited.status).toBe(429);
      expect(await identityRows({ userId: account.id })).toHaveLength(1);
      await Bun.sleep(QUIET);
      expect(await countMails(account.email, Subject.GOOGLE_UNLINKED)).toBe(0);
    },
    TEST_TIMEOUT,
  );
});
