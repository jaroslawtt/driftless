import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  accountAvatarResponseValidationSchema,
  accountSessionsResponseValidationSchema,
  AuthForwardedHeader,
  COLLABORATION_FRAGMENT_NAME,
  COLLABORATION_PROTOCOL_VERSION,
  CollaborationCloseCode,
  collaborationTicketResponseValidationSchema,
  CollaborationYjsMessageType,
  collaborationUserValidationSchema,
  documentCommentListValidationSchema,
  documentContentToYXmlFragment,
  documentContentValidationSchema,
  documentListResponseValidationSchema,
  documentResponseValidationSchema,
  encodeCollaborationState,
  getDocumentSchemaVersion,
  sanitizeDocumentContent,
  spaceValidationSchema,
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
import { config } from "~/libs/packages/config/config";
import { database } from "~/libs/packages/database/database";
import {
  deleteTestUsers,
  LOCK_WAIT_TIMEOUT_MS,
} from "~/libs/test-helpers/test-helpers";
import { documentAttachmentModel } from "~/packages/document-attachments/document-attachment.model";
import { documentModel } from "~/packages/documents/document.model";
import { userAvatarModel } from "~/packages/users/user-avatar.model";
import { userModel } from "~/packages/users/user.model";

// Ticket account/09: the account epic (ADR-0024) on the real system. Every
// test talks HTTP, and where a room matters websocket, to a separate backend
// process (`bun run src/index.ts` on driftless_test, an ATTACHMENTS_DIR of
// its own) whose mailer is the real SMTP one, pointed at Mailpit from
// `docker compose up -d` (SMTP 1025, HTTP API 8025): the mails are read back
// through Mailpit's HTTP API, as a user would read them. Mailpit is shared:
// this file reads only the messages of its own recipients (one run label in
// every address) and deletes none.
//
// Every mail of the run is checked at the end: it went to the address of the
// account it is about, to nobody else, and holds no title, text or name of
// any document or user this file made.

const BACKEND_DIRECTORY = `${import.meta.dir}/../../..`;
const ORIGIN = config.collaboration.frontendOrigin;
const MAILPIT = Bun.env["MAILPIT_URL"] ?? "http://127.0.0.1:8025";
const MAILPIT_SMTP_PORT = Bun.env["MAILPIT_SMTP_PORT"] ?? "1025";
const RUN = crypto.randomUUID().slice(0, 8);
const PASSWORD = "lovelace1";
const NEW_PASSWORD = "babbage-engine-2";
const WAIT = 10_000;
// How long a mail that must not come is given before it is called absent:
// a mail leaves after the commit, in milliseconds.
const QUIET = 1500;
const TEST_TIMEOUT = 30_000;
// A starting backend runs the retention purges and the attachment sweeper
// at once, over every row of the shared driftless_test. Tests elsewhere seed
// rows those act on under these session-level advisory locks, so the backend
// starts while all three are held, taken in the order the sweeper tests take
// theirs (5005004 before 5005002), and they are let go when it first
// answers. This file seeds no such rows.
const START_LOCK_KEYS = [5_005_004, 5_005_003, 5_005_002];

const userIds: string[] = [];
const providers: WebsocketProvider[] = [];
// Addresses that may receive mail (each account's own, at the time).
const recipients = new Set<string>();
// Titles, texts and names this file made: no mail may carry one.
const secrets = new Set<string>();
// Every address this file made: a mail may name none but its recipient's.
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

class Backend {
  public readonly port = freePort();

  public directory = "";

  private process: ReturnType<typeof Bun.spawn> | null = null;

  public get base(): string {
    return `http://127.0.0.1:${this.port}`;
  }

  public async start(): Promise<void> {
    this.directory = await mkdtemp(join(tmpdir(), "account-process-"));

    for (const key of START_LOCK_KEYS) {
      await lockConnection`SELECT pg_advisory_lock(${key})`;
    }

    try {
      this.process = Bun.spawn(["bun", "run", "src/index.ts"], {
        cwd: BACKEND_DIRECTORY,
        env: {
          ...Bun.env,
          ATTACHMENTS_DIR: this.directory,
          DATABASE_URL: Bun.env["TEST_DATABASE_URL"] ?? "",
          FRONTEND_ORIGIN: ORIGIN,
          // Not "test": under it the mailer barrel picks the in-memory
          // mailer. The database is still driftless_test.
          NODE_ENV: "development",
          PORT: String(this.port),
          SMTP_HOST: "127.0.0.1",
          SMTP_PORT: MAILPIT_SMTP_PORT,
        },
        stderr: "ignore",
        stdout: "ignore",
      });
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
    }

    if (this.directory !== "") {
      await rm(this.directory, { force: true, recursive: true });
    }
  }

  public wsUrl(): string {
    return `ws://127.0.0.1:${this.port}/collaboration/yjs`;
  }
}

const backend = new Backend();

// ----- Mailpit -----

const mailSummarySchema = z.object({
  ID: z.string(),
  To: z.array(z.object({ Address: z.string() })),
  Cc: z
    .array(z.object({ Address: z.string() }))
    .nullable()
    .optional(),
  Bcc: z
    .array(z.object({ Address: z.string() }))
    .nullable()
    .optional(),
  Subject: z.string(),
});
const mailSearchSchema = z.object({ messages: z.array(mailSummarySchema) });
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

// Every mail addressed to `address` (Mailpit's `to:` is a substring match,
// so the exact address is checked again).
const mailsTo = async (address: string): Promise<Mail[]> => {
  const found = await searchMail(`to:"${address}"`);
  const mails = await Promise.all(found.map(({ ID }) => readMail(ID)));

  return mails.filter(({ To }) => To.some((to) => to.Address === address));
};

// Waits until `address` has `count` mails with `subject`, then returns them.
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

const Subject = {
  ACCOUNT_DELETED: "Your Driftless account was deleted",
  EMAIL_CHANGED: "The email of your Driftless account was changed",
  PASSWORD_CHANGED: "Your password was changed",
  PASSWORD_RESET: "Reset your Driftless password",
} as const;

// ----- the backend's API -----

type User = {
  email: string;
  fullName: string;
  id: string;
  password: string;
  token: string;
};

const call = async (
  method: "DELETE" | "GET" | "PATCH" | "POST" | "PUT",
  path: string,
  token?: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<Response> =>
  await fetch(`${backend.base}${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      // Each call its own client address: the limiters' per-address
      // buckets never meet across tests.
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
  const address = `account-process-${RUN}-${label}-${crypto.randomUUID()}@example.com`;

  addresses.add(address);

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

  return {
    email,
    fullName,
    id: body.user.id,
    password: PASSWORD,
    token: body.session.token,
  };
};

// Another session of the same user, with a user agent of its own.
const signIn = async (
  email: string,
  password: string,
  userAgent = "Process test",
): Promise<Response> =>
  await call(
    "POST",
    "/auth/sign-in",
    undefined,
    { email, password },
    {
      [AuthForwardedHeader.USER_AGENT]: userAgent,
    },
  );

const signedIn = async (
  user: User,
  password: string,
  userAgent?: string,
): Promise<string> => {
  const response = await signIn(user.email, password, userAgent);

  expect(response.status).toBe(200);

  return sessionAnswer.parse(await response.json()).session.token;
};

const meStatus = async (token: string): Promise<number> =>
  (await call("GET", "/auth/me", token)).status;

// A word no other row of the shared database holds.
const uniqueWord = (): string => {
  const word = `zq${crypto.randomUUID().replaceAll("-", "")}`;

  secrets.add(word);

  return word;
};

const createDocument = async (owner: User): Promise<string> => {
  const title = uniqueWord();
  const doc = new Y.Doc();

  documentContentToYXmlFragment(
    sanitizeDocumentContent(
      documentContentValidationSchema.parse({
        type: "doc",
        content: [
          {
            type: "heading",
            attrs: { level: 1 },
            content: [{ type: "text", text: title }],
          },
          {
            type: "paragraph",
            content: [{ type: "text", text: uniqueWord() }],
          },
        ],
      }),
    ),
    doc.getXmlFragment(COLLABORATION_FRAGMENT_NAME),
  );

  const response = await call("POST", "/documents", owner.token, {
    state: encodeCollaborationState(Y.encodeStateAsUpdate(doc)),
  });

  expect(response.status).toBe(201);

  return documentResponseValidationSchema.parse(await response.json()).id;
};

const share = async (
  owner: User,
  documentId: string,
  member: User,
  role: "editor" | "viewer",
): Promise<void> => {
  const link = await call(
    "PUT",
    `/documents/${documentId}/share-link`,
    owner.token,
    { role },
  );

  expect(link.status).toBe(200);

  const { token } = z.object({ token: z.string() }).parse(await link.json());

  expect(
    (await call("POST", `/share-links/${token}/join`, member.token)).status,
  ).toBe(200);
};

const uploadAvatar = async (user: User): Promise<number> => {
  const response = await fetch(`${backend.base}/account/avatar`, {
    method: "PUT",
    headers: {
      authorization: `Bearer ${user.token}`,
      "content-type": "image/png",
    },
    body: png(),
  });

  expect(response.status).toBe(200);

  const { avatarVersion } = accountAvatarResponseValidationSchema.parse(
    await response.json(),
  );

  if (avatarVersion === null) throw new Error("No avatar version.");

  return avatarVersion;
};

const avatarStatus = async (viewer: User, ownerId: string): Promise<number> =>
  (await call("GET", `/users/${ownerId}/avatar`, viewer.token)).status;

// A PNG header of 64 by 64 pixels: the server reads no more.
function png(): Uint8Array {
  const bytes = new Uint8Array(64);
  const view = new DataView(bytes.buffer);

  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  view.setUint32(8, 13);
  bytes.set([0x49, 0x48, 0x44, 0x52], 12);
  view.setUint32(16, 64);
  view.setUint32(20, 64);

  return bytes;
}

// Every file name under a directory, at any depth.
const filesUnder = async (directory: string): Promise<string[]> => {
  const entries = await readdir(directory, {
    recursive: true,
    withFileTypes: true,
  });

  return entries.filter((entry) => entry.isFile()).map(({ name }) => name);
};

// ----- websocket clients -----

type Client = {
  closes: number[];
  provider: WebsocketProvider;
};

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
  const provider = new WebsocketProvider(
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
  const client: Client = { closes: [], provider };

  provider.messageHandlers[CollaborationYjsMessageType.ACK] = (
    _encoder,
    decoder,
  ) => {
    decoding.readVarUint8Array(decoder);
  };
  provider.messageHandlers[CollaborationYjsMessageType.COMMENTS] = (
    _encoder,
    decoder,
  ) => {
    decoding.readVarString(decoder);
    decoding.readVarUint(decoder);
    decoding.readVarUint(decoder);
  };
  provider.on("connection-close", (event) => {
    if (event !== null) client.closes.push(event.code);
  });
  providers.push(provider);
  await waitFor(() => provider.synced);

  return client;
};

const waitClose = async (client: Client, code: number): Promise<void> => {
  await waitFor(() => client.closes.includes(code));
};

// ----- lifecycle -----

beforeAll(async () => {
  const info = await fetch(new URL("/api/v1/info", MAILPIT)).catch(() => null);

  if (info?.status !== 200) {
    throw new Error(
      `Mailpit does not answer at ${MAILPIT}: run \`docker compose up -d\`.`,
    );
  }

  await backend.start();
}, LOCK_WAIT_TIMEOUT_MS);

afterEach(async () => {
  for (const provider of providers.splice(0)) provider.destroy();

  const ids = userIds.splice(0);

  if (ids.length > 0) {
    await deleteTestUsers(ids);
  }
});

afterAll(async () => {
  try {
    // Every mail of this run: one recipient, the account's own address, no
    // copy, and nothing of a document or another user in it.
    const found = await searchMail(`to:account-process-${RUN}-`);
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

      // Another account's address, or this account's new one in full (the
      // email-change notice masks it), is never in a mail.
      for (const address of addresses) {
        if (address !== mail.To[0]?.Address) {
          expect(mail.Text).not.toContain(address);
          expect(mail.Subject).not.toContain(address);
        }
      }
    }
  } finally {
    await backend.stop();
    await lockConnection.end();
  }
});

// ----- tests -----

describe("password reset", () => {
  test(
    "an unknown address gets the same answer and no mail; the link from the mail works once, ends every session and closes their connections with 4401",
    async () => {
      const user = await signUp("reset");
      const documentId = await createDocument(user);
      const open = await connect(documentId, user.token);
      const unknown = newAddress("unknown");
      const asked = await call(
        "POST",
        "/auth/password-reset/request",
        undefined,
        { email: user.email },
      );
      const askedUnknown = await call(
        "POST",
        "/auth/password-reset/request",
        undefined,
        { email: unknown },
      );

      expect(asked.status).toBe(202);
      expect(askedUnknown.status).toBe(202);
      expect(await askedUnknown.json()).toEqual(await asked.json());

      const [mail] = await waitMails(user.email, Subject.PASSWORD_RESET);
      const link = new RegExp(
        `${ORIGIN.replaceAll(".", "\\.")}/reset-password#token=([A-Za-z0-9_-]{43})`,
      ).exec(mail?.Text ?? "");
      const token = link?.[1] ?? "";

      expect(token).not.toBe("");

      const confirm = async (): Promise<Response> =>
        await call("POST", "/auth/password-reset/confirm", undefined, {
          token,
          password: NEW_PASSWORD,
        });

      expect((await confirm()).status).toBe(204);

      // Once only.
      const again = await confirm();

      expect(again.status).toBe(400);
      expect(await again.json()).toMatchObject({ code: "invalid-token" });

      // Every session ended, its connection closed; the new password works.
      expect(await meStatus(user.token)).toBe(401);
      await waitClose(open, CollaborationCloseCode.SESSION_ENDED);
      expect((await signIn(user.email, PASSWORD)).status).toBe(401);
      expect((await signIn(user.email, NEW_PASSWORD)).status).toBe(200);
      await waitMails(user.email, Subject.PASSWORD_CHANGED);

      // Nothing ever went to the unknown address.
      await Bun.sleep(QUIET);
      expect(await mailsTo(unknown)).toEqual([]);
    },
    TEST_TIMEOUT,
  );
});

describe("password change and sessions", () => {
  test(
    "one session ended, then all the others, then the password changed: each ended session is 401 and its connection 4401, the current one stays",
    async () => {
      const user = await signUp("sessions");
      const documentId = await createDocument(user);
      const second = await signedIn(user, PASSWORD, "Second device");
      const third = await signedIn(user, PASSWORD, "Third device");
      const secondOpen = await connect(documentId, second);
      const thirdOpen = await connect(documentId, third);
      const listed = await call("GET", "/account/sessions", user.token);

      expect(listed.status).toBe(200);

      const { items } = accountSessionsResponseValidationSchema.parse(
        await listed.json(),
      );

      expect(items).toHaveLength(3);
      expect(items[0]?.isCurrent).toBe(true);

      const secondId =
        items.find(({ userAgent }) => userAgent === "Second device")?.id ?? "";
      const currentId = items[0]?.id ?? "";

      // One session.
      expect(
        (await call("DELETE", `/account/sessions/${secondId}`, user.token))
          .status,
      ).toBe(204);
      expect(await meStatus(second)).toBe(401);
      await waitClose(secondOpen, CollaborationCloseCode.SESSION_ENDED);
      expect(await meStatus(third)).toBe(200);
      expect(thirdOpen.closes).toEqual([]);

      // The current one cannot be ended here.
      const current = await call(
        "DELETE",
        `/account/sessions/${currentId}`,
        user.token,
      );

      expect(current.status).toBe(409);
      expect(await current.json()).toMatchObject({ code: "current-session" });

      // All the others.
      const others = await call(
        "POST",
        "/account/sessions/revoke-others",
        user.token,
      );

      expect(others.status).toBe(200);
      expect(await others.json()).toEqual({ revoked: 1 });
      expect(await meStatus(third)).toBe(401);
      await waitClose(thirdOpen, CollaborationCloseCode.SESSION_ENDED);

      // The password: a wrong current one is 403, never 401.
      const fourth = await signedIn(user, PASSWORD, "Fourth device");
      const fourthOpen = await connect(documentId, fourth);
      const wrong = await call("POST", "/account/password", user.token, {
        currentPassword: "not-the-password",
        newPassword: NEW_PASSWORD,
      });

      expect(wrong.status).toBe(403);
      expect(await wrong.json()).toMatchObject({ code: "wrong-password" });

      const changed = await call("POST", "/account/password", user.token, {
        currentPassword: PASSWORD,
        newPassword: NEW_PASSWORD,
      });

      expect(changed.status).toBe(204);
      expect(await meStatus(fourth)).toBe(401);
      await waitClose(fourthOpen, CollaborationCloseCode.SESSION_ENDED);
      expect(await meStatus(user.token)).toBe(200);
      expect((await signIn(user.email, PASSWORD)).status).toBe(401);
      expect((await signIn(user.email, NEW_PASSWORD)).status).toBe(200);

      const [mail] = await waitMails(user.email, Subject.PASSWORD_CHANGED);

      expect(mail?.Text).toContain("signed out");
    },
    TEST_TIMEOUT,
  );
});

describe("email change", () => {
  test(
    "the notice goes to the previous address with the new one masked, nothing to the new one; no session ends",
    async () => {
      const user = await signUp("email");
      const next = newAddress("next");
      const changed = await call("POST", "/account/email", user.token, {
        email: next,
        password: PASSWORD,
      });

      expect(changed.status).toBe(200);
      expect(await changed.json()).toMatchObject({ user: { email: next } });

      const [mail] = await waitMails(user.email, Subject.EMAIL_CHANGED);

      expect(mail?.Text).toContain("a***@example.com");
      expect(mail?.Text).not.toContain(next);
      expect(await meStatus(user.token)).toBe(200);
      expect((await signIn(user.email, PASSWORD)).status).toBe(401);
      expect((await signIn(next, PASSWORD)).status).toBe(200);

      // The new address is unconfirmed: it receives nothing.
      await Bun.sleep(QUIET);
      expect(await mailsTo(next)).toEqual([]);
    },
    TEST_TIMEOUT,
  );
});

describe("avatars", () => {
  test(
    "a shared document and a shared space show the avatar, a stranger and a document in Trash do not; the list and presence carry the version",
    async () => {
      const owner = await signUp("avatar-owner");
      const member = await signUp("avatar-member");
      const spaceOwner = await signUp("avatar-space-owner");
      const spaceMember = await signUp("avatar-space-member");
      const stranger = await signUp("avatar-stranger");
      const version = await uploadAvatar(owner);
      const spaceVersion = await uploadAvatar(spaceOwner);
      const documentId = await createDocument(owner);

      await share(owner, documentId, member, "viewer");

      // A shared document: both ways for the picture that exists.
      const picture = await call(
        "GET",
        `/users/${owner.id}/avatar`,
        member.token,
      );

      expect(picture.status).toBe(200);
      expect(picture.headers.get("content-type")).toBe("image/png");
      expect(picture.headers.get("x-content-type-options")).toBe("nosniff");
      expect(await avatarStatus(owner, owner.id)).toBe(200);
      expect(await avatarStatus(stranger, owner.id)).toBe(404);

      // A shared space with no document in it.
      const createdSpace = await call("POST", "/spaces", spaceOwner.token, {
        name: uniqueWord(),
      });

      expect(createdSpace.status).toBe(201);

      const spaceId = spaceValidationSchema.parse(await createdSpace.json()).id;
      const spaceLink = await call(
        "PUT",
        `/spaces/${spaceId}/share-link`,
        spaceOwner.token,
        { role: "viewer" },
      );
      const { token: spaceToken } = z
        .object({ token: z.string() })
        .parse(await spaceLink.json());

      expect(
        (
          await call(
            "POST",
            `/space-links/${spaceToken}/join`,
            spaceMember.token,
          )
        ).status,
      ).toBe(200);
      expect(await avatarStatus(spaceMember, spaceOwner.id)).toBe(200);
      expect(await avatarStatus(stranger, spaceOwner.id)).toBe(404);
      expect(await avatarStatus(member, spaceOwner.id)).toBe(404);

      // The list: the owner's id and version.
      const list = await call("GET", "/documents", member.token);
      const item = documentListResponseValidationSchema
        .parse(await list.json())
        .items.find(({ id }) => id === documentId);

      expect(item?.owner).toMatchObject({
        id: owner.id,
        avatarVersion: version,
      });

      // Presence: the room writes the version it read with the ticket.
      const memberOpen = await connect(documentId, member.token);

      await connect(documentId, owner.token);
      await waitFor(() =>
        [...memberOpen.provider.awareness.getStates().values()].some(
          (state) =>
            collaborationUserValidationSchema.safeParse(state["user"]).data
              ?.id === owner.id,
        ),
      );

      const ownerPresence = [
        ...memberOpen.provider.awareness.getStates().values(),
      ]
        .map(
          (state) =>
            collaborationUserValidationSchema.safeParse(state["user"]).data,
        )
        .find((user) => user?.id === owner.id);

      expect(ownerPresence).toMatchObject({
        id: owner.id,
        name: owner.fullName,
        avatarVersion: version,
      });
      expect(spaceVersion).not.toBe(version);

      // A document in Trash shares nothing: the member sees initials.
      expect(
        (
          await call("POST", "/documents/trash", owner.token, {
            ids: [documentId],
          })
        ).status,
      ).toBe(200);
      expect(await avatarStatus(member, owner.id)).toBe(404);
    },
    TEST_TIMEOUT,
  );
});

describe("account deletion", () => {
  test(
    "a member's open room closes with 4404, the attachment and avatar files leave the disk, a comment in another's document stays as \"Deleted user\", one mail to the account",
    async () => {
      const owner = await signUp("deleted");
      const member = await signUp("survivor");
      const documentId = await createDocument(owner);
      const othersDocument = await createDocument(member);

      await share(owner, documentId, member, "editor");
      await share(member, othersDocument, owner, "editor");

      // A thread by the owner in the member's document.
      const [row] = await database.client
        .select({ generation: documentModel.generation })
        .from(documentModel)
        .where(eq(documentModel.id, othersDocument));
      const position = Buffer.from(
        Y.encodeRelativePosition(
          Y.createRelativePositionFromTypeIndex(
            new Y.Doc().getXmlFragment(COLLABORATION_FRAGMENT_NAME),
            0,
          ),
        ),
      ).toString("base64");
      const thread = await call(
        "POST",
        `/documents/${othersDocument}/comments`,
        owner.token,
        {
          requestId: crypto.randomUUID(),
          generation: row?.generation,
          anchor: { start: position, end: position },
          quote: "the quote",
          body: uniqueWord(),
        },
      );

      expect(thread.status).toBe(201);

      // An attachment of the deleted document and the owner's avatar.
      const attachment = await fetch(
        `${backend.base}/documents/${documentId}/attachments`,
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${owner.token}`,
            "x-attachment-name": "notes.bin",
          },
          body: new Uint8Array([1, 2, 3, 4]),
        },
      );

      expect(attachment.status).toBe(201);
      await uploadAvatar(owner);

      const [attachmentRow] = await database.client
        .select({ storageKey: documentAttachmentModel.storageKey })
        .from(documentAttachmentModel)
        .where(eq(documentAttachmentModel.documentId, documentId));
      const [avatarRow] = await database.client
        .select({ storageKey: userAvatarModel.storageKey })
        .from(userAvatarModel)
        .where(eq(userAvatarModel.userId, owner.id));
      const keys = [attachmentRow?.storageKey, avatarRow?.storageKey];

      expect(await filesUnder(backend.directory)).toEqual(
        expect.arrayContaining(keys),
      );

      const memberOpen = await connect(documentId, member.token);

      // Refusals first: nothing is deleted.
      const mismatch = await call("POST", "/account/delete", owner.token, {
        email: member.email,
        password: PASSWORD,
      });

      expect(mismatch.status).toBe(422);
      expect(await mismatch.json()).toMatchObject({ code: "email-mismatch" });

      const wrong = await call("POST", "/account/delete", owner.token, {
        email: owner.email,
        password: "not-the-password",
      });

      expect(wrong.status).toBe(403);

      const deleted = await call("POST", "/account/delete", owner.token, {
        email: owner.email,
        password: PASSWORD,
      });

      expect(deleted.status).toBe(204);
      await waitClose(memberOpen, CollaborationCloseCode.DOCUMENT_DELETED);
      expect(await meStatus(owner.token)).toBe(401);
      expect(
        (await call("GET", `/documents/${documentId}`, member.token)).status,
      ).toBe(404);
      expect(await avatarStatus(member, owner.id)).toBe(404);

      const files = await filesUnder(backend.directory);

      for (const key of keys) expect(files).not.toContain(key);

      // The comment stays in the member's document, with no author.
      const comments = await call(
        "GET",
        `/documents/${othersDocument}/comments`,
        member.token,
      );
      const { threads } = documentCommentListValidationSchema.parse(
        await comments.json(),
      );

      expect(threads).toHaveLength(1);
      expect(threads[0]?.author).toBeNull();
      expect(threads[0]?.firstComment.author).toBeNull();

      const [mail] = await waitMails(owner.email, Subject.ACCOUNT_DELETED);

      expect(mail?.To).toEqual([
        expect.objectContaining({ Address: owner.email }),
      ]);
      await Bun.sleep(QUIET);
      expect(
        (await mailsTo(owner.email)).filter(
          ({ Subject: subject }) => subject === Subject.ACCOUNT_DELETED,
        ),
      ).toHaveLength(1);
      expect(await mailsTo(member.email)).toEqual([]);
    },
    TEST_TIMEOUT,
  );

  // Two deletions with one session at the same moment (ticket account/09,
  // debt of account/06): one is 204; the other is 204 when it read the
  // account before the first committed, 401 when after (the session went
  // with the account). Which one happens is the scheduler's; both are
  // right, and either way one mail.
  test(
    "two deletions at once: one 204, the other 204 or 401, never 403; one mail",
    async () => {
      const user = await signUp("twice");
      const body = { email: user.email, password: PASSWORD };
      const statuses = (
        await Promise.all([
          call("POST", "/account/delete", user.token, body),
          call("POST", "/account/delete", user.token, body),
        ])
      ).map(({ status }) => status);

      expect(statuses).toContain(204);

      for (const status of statuses) expect([204, 401]).toContain(status);

      await waitMails(user.email, Subject.ACCOUNT_DELETED);
      await Bun.sleep(QUIET);
      expect(
        (await mailsTo(user.email)).filter(
          ({ Subject: subject }) => subject === Subject.ACCOUNT_DELETED,
        ),
      ).toHaveLength(1);

      const rows = await database.client
        .select({ id: userModel.id })
        .from(userModel)
        .where(eq(userModel.id, user.id));

      expect(rows).toEqual([]);
    },
    TEST_TIMEOUT,
  );
});
