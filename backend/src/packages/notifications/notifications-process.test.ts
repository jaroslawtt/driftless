import {
  COLLABORATION_FRAGMENT_NAME,
  COLLABORATION_PROTOCOL_VERSION,
  collaborationTicketResponseValidationSchema,
  CollaborationYjsMessageType,
  documentCommentThreadDetailValidationSchema,
  documentContentToYXmlFragment,
  documentContentValidationSchema,
  documentResponseValidationSchema,
  documentVersionDetailValidationSchema,
  documentVersionRestorePreparationValidationSchema,
  encodeCollaborationState,
  getDocumentSchemaVersion,
  type NotificationDto,
  type NotificationListResponseDto,
  notificationListValidationSchema,
  type NotificationTypeValue,
  notificationUnreadCountValidationSchema,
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
import { and, eq, inArray } from "drizzle-orm";
import * as decoding from "lib0/decoding";
import postgres from "postgres";
import { WebsocketProvider } from "y-websocket";
import * as Y from "yjs";
import { z } from "zod";
import { notificationModel } from "./notification.model";
import { notificationProducer } from "./notifications";
import { config } from "~/libs/packages/config/config";
import { database } from "~/libs/packages/database/database";
import { documentModel } from "~/packages/documents/document.model";
import { userModel } from "~/packages/users/user.model";

// Ticket notifications/07: notifications on the real system (ADR-0021).
// Every test talks HTTP, and where a room matters websocket, to a separate
// backend process (`bun run src/index.ts`, strict history mode on for that
// process only, so restore works; driftless_test), so the producers run
// after the real commits and the list is read through the real routes. A
// separate process gives no `settled()`: rows are awaited by polling
// `GET /notifications` with a timeout, and "nothing came" is checked after a
// quiet period. Users are throwaway and only their rows are deleted
// (documents, spaces, comments and notifications cascade). Titles and texts
// are random per test: the database is shared by every worktree.
//
// Every list this file reads is also checked for the texts of the comments
// it wrote: a notification holds ids and a count, never a comment's text.

const BACKEND_DIRECTORY = `${import.meta.dir}/../../..`;
const ORIGIN = config.collaboration.frontendOrigin;
const WAIT = 8000;
// How long a producer's task has to finish before a test calls a row
// absent; it takes a few milliseconds, and the one list read follows it.
const QUIET = 800;
const POLL_TIMEOUT = 5000;
const POLL_INTERVAL = 200;
const DAY = 86_400_000;
// The slow tests take 4-6 s; bun's default of 5 s would be too tight.
const TEST_TIMEOUT = 30_000;
// Retention purges delete every expired row, not only this test's. A backend
// purges once at boot, so every backend this file starts is started while
// this session-level advisory lock is held (the purge tests of the
// notifications package hold the same key), and the test that seeds expired
// rows holds it from the seeding to its end. The lock is let go when the
// started backend first answers a request: nothing tells this file when the
// boot purge itself has ended, so it relies on that purge running at once
// and being short, not on a guarantee.
const PURGE_LOCK_KEY = 5_005_003;

const userIds: string[] = [];
const providers: WebsocketProvider[] = [];
const backends: Backend[] = [];
// Texts of comments written by the tests: no answer may carry one.
const secrets = new Set<string>();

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

class Backend {
  public readonly port = freePort();

  private process: ReturnType<typeof Bun.spawn> | null = null;

  public get base(): string {
    return `http://127.0.0.1:${this.port}`;
  }

  public async start(): Promise<void> {
    this.process = Bun.spawn(["bun", "run", "src/index.ts"], {
      cwd: BACKEND_DIRECTORY,
      env: {
        ...Bun.env,
        DATABASE_URL: Bun.env["TEST_DATABASE_URL"] ?? "",
        FRONTEND_ORIGIN: ORIGIN,
        HISTORY_RESTORE_ENABLED: "true",
        PORT: String(this.port),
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
    });
  }

  // SIGTERM: the process writes every room before it exits (ADR-0010).
  public async stop(): Promise<void> {
    const running = this.process;

    this.process = null;

    if (running === null) return;

    running.kill("SIGTERM");
    await running.exited;
  }

  public wsUrl(): string {
    return `ws://127.0.0.1:${this.port}/collaboration/yjs`;
  }
}

const lockConnection = postgres(config.database.url, {
  max: 1,
  onnotice: () => {},
});

const lockPurges = async (): Promise<void> => {
  await lockConnection`SELECT pg_advisory_lock(${PURGE_LOCK_KEY})`;
};

const unlockPurges = async (): Promise<void> => {
  await lockConnection`SELECT pg_advisory_unlock(${PURGE_LOCK_KEY})`;
};

let shared: Backend;

// A starting backend runs the retention purge at once: start it under the
// lock. The lock is released when `/auth/me` answers, not when the purge ends.
const startBackend = async (): Promise<Backend> => {
  const backend = new Backend();

  backends.push(backend);
  await lockPurges();

  try {
    await backend.start();
  } finally {
    await unlockPurges();
  }

  return backend;
};

beforeAll(async () => {
  shared = await startBackend();
});

afterEach(async () => {
  for (const provider of providers.splice(0)) provider.destroy();

  secrets.clear();

  const ids = userIds.splice(0);

  if (ids.length > 0) {
    await database.client.delete(userModel).where(inArray(userModel.id, ids));

    // The cleanup: nothing of the users is left in the table.
    const left = await database.client
      .select({ id: notificationModel.id })
      .from(notificationModel)
      .where(inArray(notificationModel.userId, ids));

    expect(left).toEqual([]);
  }
});

afterAll(async () => {
  for (const backend of backends.splice(0)) await backend.stop();

  await lockConnection.end();
});

type User = { fullName: string; id: string; token: string };

const call = async (
  backend: Backend,
  method: "DELETE" | "GET" | "PATCH" | "POST" | "PUT",
  path: string,
  token?: string,
  body?: unknown,
): Promise<Response> =>
  await fetch(`${backend.base}${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

const signUp = async (fullName: string): Promise<User> => {
  const response = await call(shared, "POST", "/auth/sign-up", undefined, {
    fullName,
    email: `notifications-process-${crypto.randomUUID()}@example.com`,
    password: "lovelace1",
    hasAcceptedTerms: true,
  });
  const body = z
    .object({
      user: z.object({ id: z.guid() }),
      session: z.object({ token: z.string() }),
    })
    .parse(await response.json());

  userIds.push(body.user.id);

  return { fullName, id: body.user.id, token: body.session.token };
};

// A word no other row of the shared database holds.
const uniqueWord = (): string => `zq${crypto.randomUUID().replaceAll("-", "")}`;

const paragraph = (text: string) => ({
  type: "paragraph",
  content: [{ type: "text", text }],
});

const fragmentOf = (doc: Y.Doc): Y.XmlFragment =>
  doc.getXmlFragment(COLLABORATION_FRAGMENT_NAME);

const createDocument = async (owner: User, title: string): Promise<string> => {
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
          paragraph("Body of the document."),
        ],
      }),
    ),
    fragmentOf(doc),
  );

  const response = await call(shared, "POST", "/documents", owner.token, {
    state: encodeCollaborationState(Y.encodeStateAsUpdate(doc)),
  });

  expect(response.status).toBe(201);

  return documentResponseValidationSchema.parse(await response.json()).id;
};

type Role = "editor" | "viewer";

const linkToken = async (
  owner: User,
  documentId: string,
  role: Role,
): Promise<string> => {
  const link = await call(
    shared,
    "PUT",
    `/documents/${documentId}/share-link`,
    owner.token,
    { role },
  );

  expect(link.status).toBe(200);

  return z.object({ token: z.string() }).parse(await link.json()).token;
};

const join = async (user: User, token: string): Promise<void> => {
  const joined = await call(
    shared,
    "POST",
    `/share-links/${token}/join`,
    user.token,
  );

  expect(joined.status).toBe(200);
};

const share = async (
  owner: User,
  documentId: string,
  user: User,
  role: Role,
): Promise<void> => {
  await join(user, await linkToken(owner, documentId, role));
};

const setMemberRole = async (
  owner: User,
  documentId: string,
  user: User,
  role: Role,
): Promise<void> => {
  const response = await call(
    shared,
    "PATCH",
    `/documents/${documentId}/members/${user.id}`,
    owner.token,
    { role },
  );

  expect(response.status).toBe(200);
};

const removeMember = async (
  owner: User,
  documentId: string,
  user: User,
): Promise<void> => {
  const response = await call(
    shared,
    "DELETE",
    `/documents/${documentId}/members/${user.id}`,
    owner.token,
  );

  expect(response.status).toBe(204);
};

const lifecycle = async (
  owner: User,
  action: "purge" | "restore" | "trash",
  documentId: string,
): Promise<void> => {
  const response = await call(
    shared,
    "POST",
    `/documents/${action}`,
    owner.token,
    { ids: [documentId] },
  );

  expect(response.status).toBe(action === "trash" ? 200 : 204);
};

const createSpace = async (owner: User, name: string): Promise<string> => {
  const response = await call(shared, "POST", "/spaces", owner.token, {
    name,
  });

  expect(response.status).toBe(201);

  return spaceValidationSchema.parse(await response.json()).id;
};

const setSpaceLink = async (
  owner: User,
  spaceId: string,
  role: Role,
): Promise<string> => {
  const link = await call(
    shared,
    "PUT",
    `/spaces/${spaceId}/share-link`,
    owner.token,
    { role },
  );

  expect(link.status).toBe(200);

  return z.object({ token: z.string() }).parse(await link.json()).token;
};

const joinSpace = async (user: User, token: string): Promise<void> => {
  const joined = await call(
    shared,
    "POST",
    `/space-links/${token}/join`,
    user.token,
  );

  expect(joined.status).toBe(200);
};

// ----- reading notifications -----

type List = NotificationListResponseDto & { raw: string };

// A read is limited to 60 a minute per user: a 429 is waited out.
const readJson = async (
  user: User,
  path: string,
): Promise<{ body: unknown; raw: string }> => {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const response = await call(shared, "GET", path, user.token);

    if (response.status === 429) {
      await Bun.sleep(Number(response.headers.get("retry-after") ?? 2) * 1000);
      continue;
    }

    expect(response.status).toBe(200);

    const raw = await response.text();
    const body: unknown = JSON.parse(raw);

    // A notification holds ids and a count, never a comment's text.
    for (const secret of secrets) expect(raw).not.toContain(secret);

    return { body, raw };
  }

  throw new Error("Rate limited five times in a row.");
};

const listOf = async (user: User): Promise<List> => {
  const { body, raw } = await readJson(user, "/notifications?pageSize=50");

  return { ...notificationListValidationSchema.parse(body), raw };
};

const unreadCountOf = async (user: User): Promise<number> =>
  notificationUnreadCountValidationSchema.parse(
    (await readJson(user, "/notifications/unread-count")).body,
  ).unreadCount;

const itemsOf = (list: List, type: NotificationTypeValue): NotificationDto[] =>
  list.items.filter((item) => item.type === type);

const describeList = (list: List): string =>
  JSON.stringify(
    list.items.map(({ count, readAt, type }) => ({
      count,
      read: readAt !== null,
      type,
    })),
  );

// Polls `GET /notifications` until the predicate holds: the producers write
// in a task of their own after the request that caused them.
const waitList = async (
  user: User,
  predicate: (list: List) => boolean,
  timeout = POLL_TIMEOUT,
): Promise<List> => {
  const deadline = Date.now() + timeout;

  for (;;) {
    const list = await listOf(user);

    if (predicate(list)) return list;

    if (Date.now() > deadline) {
      throw new Error(
        `Timed out waiting for a notification; the list is ${describeList(list)}.`,
      );
    }

    await Bun.sleep(POLL_INTERVAL);
  }
};

// "Nothing came": one read after the producers have had time to write.
const quietList = async (user: User): Promise<List> => {
  await Bun.sleep(QUIET);

  return await listOf(user);
};

const postStatus = async (
  user: User,
  path: string,
  body?: unknown,
): Promise<number> =>
  (await call(shared, "POST", path, user.token, body)).status;

const disable = async (user: User, type: NotificationTypeValue) => {
  const response = await call(
    shared,
    "PUT",
    "/notifications/preferences",
    user.token,
    { preferences: [{ type, inApp: false }] },
  );

  expect(response.status).toBe(200);
};

// ----- comments -----

const position = (): string => {
  const fragment = new Y.Doc().getXmlFragment(COLLABORATION_FRAGMENT_NAME);

  return Buffer.from(
    Y.encodeRelativePosition(
      Y.createRelativePositionFromTypeIndex(fragment, 0),
    ),
  ).toString("base64");
};

const generationOf = async (documentId: string): Promise<string> => {
  const [row] = await database.client
    .select({ generation: documentModel.generation })
    .from(documentModel)
    .where(eq(documentModel.id, documentId));

  return row?.generation ?? "";
};

// The body is "@Name @Name secret", the secret being the text no
// notification may carry; each mention stands over its "@Name".
const startThread = async (
  author: User,
  documentId: string,
  { mentions = [], secret }: { mentions?: User[]; secret: string },
): Promise<{ commentId: string; threadId: string }> => {
  secrets.add(secret);

  let offset = 0;
  const ranges = mentions.map((user) => {
    const length = Array.from(`@${user.fullName}`).length;
    const range = { userId: user.id, start: offset, end: offset + length };

    offset += length + 1;

    return range;
  });
  const response = await call(
    shared,
    "POST",
    `/documents/${documentId}/comments`,
    author.token,
    {
      requestId: crypto.randomUUID(),
      generation: await generationOf(documentId),
      anchor: { start: position(), end: position() },
      quote: "the quote",
      body: [...mentions.map(({ fullName }) => `@${fullName}`), secret].join(
        " ",
      ),
      mentions: ranges,
    },
  );

  expect(response.status).toBe(201);

  const detail = documentCommentThreadDetailValidationSchema.parse(
    await response.json(),
  );

  return { commentId: detail.comments[0]?.id ?? "", threadId: detail.id };
};

const reply = async (
  author: User,
  documentId: string,
  threadId: string,
  secret: string,
): Promise<void> => {
  secrets.add(secret);

  const response = await call(
    shared,
    "POST",
    `/documents/${documentId}/comments/${threadId}/comments`,
    author.token,
    { requestId: crypto.randomUUID(), body: secret },
  );

  expect(response.status).toBe(201);
};

// ----- rooms and restore -----

class Client {
  public readonly doc = new Y.Doc();

  public provider!: WebsocketProvider;
}

const connect = async (documentId: string, user: User): Promise<Client> => {
  const response = await call(
    shared,
    "POST",
    `/documents/${documentId}/collaboration-ticket`,
    user.token,
    {
      schemaVersion: getDocumentSchemaVersion(),
      protocolVersion: COLLABORATION_PROTOCOL_VERSION,
    },
  );

  expect(response.status).toBe(200);

  const ticket = collaborationTicketResponseValidationSchema.parse(
    await response.json(),
  );
  const client = new Client();

  client.provider = new WebsocketProvider(
    shared.wsUrl(),
    documentId,
    client.doc,
    {
      WebSocketPolyfill: OriginWebSocket,
      disableBc: true,
      params: { ticket: ticket.ticket },
      shouldReconnect: () => false,
    },
  );
  client.provider.messageHandlers[CollaborationYjsMessageType.ACK] = (
    _encoder,
    decoder,
  ) => {
    decoding.readVarUint8Array(decoder);
  };
  client.provider.messageHandlers[CollaborationYjsMessageType.COMMENTS] = (
    _encoder,
    decoder,
  ) => {
    decoding.readVarString(decoder);
    decoding.readVarUint(decoder);
    decoding.readVarUint(decoder);
  };
  providers.push(client.provider);
  await waitFor(() => client.provider.synced);

  return client;
};

const checkpoint = async (
  owner: User,
  documentId: string,
  name: string,
): Promise<string> => {
  const response = await call(
    shared,
    "POST",
    `/documents/${documentId}/versions`,
    owner.token,
    { name },
  );

  expect(response.status).toBe(201);

  return documentVersionDetailValidationSchema.parse(await response.json())
    .version.id;
};

// Prepares and confirms a restore; `operationId` is the retry key.
const restoreTo = async (
  owner: User,
  documentId: string,
  versionId: string,
  operationId = crypto.randomUUID(),
): Promise<string> => {
  const preparationResponse = await call(
    shared,
    "POST",
    `/documents/${documentId}/versions/restore-preparation`,
    owner.token,
  );

  expect(preparationResponse.status).toBe(200);

  const preparation = documentVersionRestorePreparationValidationSchema.parse(
    await preparationResponse.json(),
  );
  const restored = await call(
    shared,
    "POST",
    `/documents/${documentId}/versions/${versionId}/restore`,
    owner.token,
    { token: preparation.token, operationId },
  );

  expect(restored.status).toBe(200);

  return z.object({ outcome: z.string() }).parse(await restored.json()).outcome;
};

const searchTotal = async (user: User, q: string): Promise<number> => {
  const response = await call(
    shared,
    "GET",
    `/documents?${new URLSearchParams({ q }).toString()}`,
    user.token,
  );

  expect(response.status).toBe(200);

  return z.object({ total: z.number() }).parse(await response.json()).total;
};

const rowsOf = async (userId: string, type?: NotificationTypeValue) =>
  await database.client
    .select()
    .from(notificationModel)
    .where(
      and(
        eq(notificationModel.userId, userId),
        type === undefined ? undefined : eq(notificationModel.type, type),
      ),
    );

const forget = async (...users: User[]): Promise<void> => {
  await database.client.delete(notificationModel).where(
    inArray(
      notificationModel.userId,
      users.map(({ id }) => id),
    ),
  );
};

describe("notifications on a real backend process", () => {
  test(
    "a mention and replies reach participants with nothing open; replies merge; reading and the count follow",
    async () => {
      const owner = await signUp("Ada");
      const editor = await signUp("Eve");
      const viewer = await signUp("Vera");
      const title = `Plan ${uniqueWord()}`;
      const documentId = await createDocument(owner, title);

      await share(owner, documentId, editor, "editor");
      await share(owner, documentId, viewer, "viewer");

      // The invitations arrive first; the viewer reads them away.
      const invited = await waitList(viewer, (list) => list.unreadCount === 1);

      expect(invited.items[0]).toMatchObject({
        type: "document-access",
        role: "viewer",
        document: { id: documentId, title },
        actor: { id: owner.id, fullName: "Ada" },
      });
      expect(await postStatus(viewer, "/notifications/read-all")).toBe(204);
      await waitList(editor, (list) => list.unreadCount === 1);
      expect(await postStatus(editor, "/notifications/read-all")).toBe(204);
      expect(await unreadCountOf(viewer)).toBe(0);
      expect(await unreadCountOf(editor)).toBe(0);

      // The editor starts a thread and mentions the viewer.
      const { commentId, threadId } = await startThread(editor, documentId, {
        mentions: [viewer],
        secret: uniqueWord(),
      });
      const mentioned = await waitList(
        viewer,
        (list) => itemsOf(list, "mention").length === 1,
      );
      const [mention] = itemsOf(mentioned, "mention");

      expect(mention).toMatchObject({
        actor: { id: editor.id, fullName: "Eve" },
        commentId,
        count: 1,
        document: { id: documentId, title },
        readAt: null,
        threadId,
      });
      expect(mentioned.unreadCount).toBe(1);
      expect(await unreadCountOf(viewer)).toBe(1);
      // The author is told nothing about their own thread.
      expect(await unreadCountOf(editor)).toBe(0);
      expect(itemsOf(await listOf(editor), "mention")).toEqual([]);

      // The viewer replies: the thread's author is told, the viewer is not.
      await reply(viewer, documentId, threadId, uniqueWord());

      const firstReply = await waitList(
        editor,
        (list) => itemsOf(list, "comment-reply").length === 1,
      );

      expect(itemsOf(firstReply, "comment-reply")[0]).toMatchObject({
        actor: { id: viewer.id, fullName: "Vera" },
        count: 1,
        threadId,
      });
      expect(itemsOf(await listOf(viewer), "comment-reply")).toEqual([]);

      // The owner replies twice: the thread's two authors are told, and the
      // unread rows of the thread merge into one with a count.
      await reply(owner, documentId, threadId, uniqueWord());
      await reply(owner, documentId, threadId, uniqueWord());

      const merged = await waitList(editor, (list) =>
        itemsOf(list, "comment-reply").some(({ count }) => count === 3),
      );

      expect(itemsOf(merged, "comment-reply")).toHaveLength(1);
      expect(itemsOf(merged, "comment-reply")[0]).toMatchObject({
        actor: { id: owner.id },
        count: 3,
      });
      expect(merged.unreadCount).toBe(1);

      const viewerMerged = await waitList(viewer, (list) =>
        itemsOf(list, "comment-reply").some(({ count }) => count === 2),
      );

      // The viewer has a mention and a merged reply, both unread.
      expect(viewerMerged.unreadCount).toBe(2);
      expect(itemsOf(viewerMerged, "mention")).toHaveLength(1);

      // The owner never wrote before: nothing came to them about their own
      // replies.
      expect((await listOf(owner)).items).toEqual([]);

      // Reading one row lowers the count and keeps the row; a later reply
      // starts a new row, not a merge into the read one.
      const [replyRow] = itemsOf(merged, "comment-reply");

      expect(
        await postStatus(editor, `/notifications/${replyRow?.id}/read`),
      ).toBe(204);
      expect(await unreadCountOf(editor)).toBe(0);
      await reply(owner, documentId, threadId, uniqueWord());

      const split = await waitList(
        editor,
        (list) => itemsOf(list, "comment-reply").length === 2,
      );

      expect(
        itemsOf(split, "comment-reply")
          .map(({ count, readAt }) => [count, readAt === null])
          .sort(),
      ).toEqual([
        [1, true],
        [3, false],
      ]);
      expect(split.unreadCount).toBe(1);
      expect(await postStatus(editor, "/notifications/read-all")).toBe(204);
      expect(await unreadCountOf(editor)).toBe(0);
    },
    TEST_TIMEOUT,
  );

  test(
    "a document link and a space link each tell once; a lowering or a repeat tells nothing; one space join is one space-access",
    async () => {
      const owner = await signUp("Ada");
      const guest = await signUp("Gus");
      const late = await signUp("Lia");
      const member = await signUp("Mia");
      const documentId = await createDocument(owner, `Linked ${uniqueWord()}`);

      // The document link: a first access, then a raise by the link.
      await join(guest, await linkToken(owner, documentId, "viewer"));
      await waitList(
        guest,
        (list) => itemsOf(list, "document-access").length === 1,
      );
      await join(guest, await linkToken(owner, documentId, "editor"));

      const raised = await waitList(
        guest,
        (list) => itemsOf(list, "document-access").length === 2,
      );

      expect(
        itemsOf(raised, "document-access")
          .map(({ role }) => role)
          .sort(),
      ).toEqual(["editor", "viewer"]);

      // A lowered role, the same role again and a repeated join tell nothing.
      await setMemberRole(owner, documentId, guest, "viewer");
      await setMemberRole(owner, documentId, guest, "viewer");
      await join(guest, await linkToken(owner, documentId, "viewer"));

      // The owner opens their own document link: the join writes nothing and
      // tells nobody. Another guest's join on the same link is the control that
      // the producers run, so the owner's empty list is not a vacuous check.
      const ownLink = await linkToken(owner, documentId, "viewer");

      await join(owner, ownLink);
      await join(late, ownLink);
      await waitList(
        late,
        (list) => itemsOf(list, "document-access").length === 1,
      );

      const [guestList, ownerAfterLink] = await Promise.all([
        quietList(guest),
        quietList(owner),
      ]);

      expect(itemsOf(guestList, "document-access")).toHaveLength(2);
      expect(ownerAfterLink.items).toEqual([]);

      // The space link: ten documents move in, one join is one space-access.
      const spaceName = `Team ${uniqueWord()}`;
      const spaceId = await createSpace(owner, spaceName);
      const ids: string[] = [];

      for (let index = 0; index < 10; index += 1) {
        ids.push(await createDocument(owner, `Space doc ${index}`));
      }

      const moved = await call(shared, "POST", "/documents/move", owner.token, {
        ids,
        spaceId,
      });

      expect(moved.status).toBe(204);

      // The owner opens their own space link too (a join that writes nothing);
      // the member's join on the same link is the control.
      const spaceToken = await setSpaceLink(owner, spaceId, "viewer");

      await joinSpace(owner, spaceToken);
      await joinSpace(member, spaceToken);

      const joined = await waitList(
        member,
        (list) => itemsOf(list, "space-access").length === 1,
      );
      const settledList = await quietList(member);

      expect(joined.items).toHaveLength(1);
      expect(settledList.items).toHaveLength(1);
      expect(settledList.items[0]).toMatchObject({
        type: "space-access",
        role: "viewer",
        space: { id: spaceId, name: spaceName },
        document: null,
        actor: { id: owner.id },
      });
      expect(itemsOf(settledList, "document-access")).toEqual([]);
      expect((await listOf(owner)).items).toEqual([]);

      // A lowering and a repeat of the same role tell nothing.
      const patch = async (role: Role) =>
        await call(
          shared,
          "PATCH",
          `/spaces/${spaceId}/members/${member.id}`,
          owner.token,
          { role },
        );

      expect((await patch("viewer")).status).toBe(200);
      expect((await patch("viewer")).status).toBe(200);
      expect((await quietList(member)).items).toHaveLength(1);

      // Removed from the space: the item goes, with the space's name.
      const removed = await call(
        shared,
        "DELETE",
        `/spaces/${spaceId}/members/${member.id}`,
        owner.token,
      );

      expect(removed.status).toBe(204);

      const after = await waitList(member, (list) => list.items.length === 0);

      expect(after.unreadCount).toBe(0);
      expect(after.raw).not.toContain(spaceName);
      expect(await unreadCountOf(member)).toBe(0);
    },
    TEST_TIMEOUT,
  );

  test(
    "a restore in strict mode tells the editors only; an already-current repeat tells no one",
    async () => {
      const owner = await signUp("Ada");
      const editor = await signUp("Eve");
      const viewer = await signUp("Vera");
      const title = `Restorable ${uniqueWord()}`;
      const documentId = await createDocument(owner, title);

      await share(owner, documentId, editor, "editor");
      await share(owner, documentId, viewer, "viewer");
      await waitList(editor, (list) => list.unreadCount === 1);
      await waitList(viewer, (list) => list.unreadCount === 1);
      await forget(editor, viewer);

      const versionId = await checkpoint(owner, documentId, "Before");

      // The document must differ from the version, or a restore is a no-op.
      const typed = uniqueWord();
      const client = await connect(documentId, owner);
      const added = new Y.XmlElement("paragraph");

      added.insert(0, [new Y.XmlText(`typed ${typed}`)]);
      fragmentOf(client.doc).insert(0, [added]);
      await waitFor(async () => (await searchTotal(owner, typed)) > 0);

      expect(await restoreTo(owner, documentId, versionId)).toBe("restored");

      const told = await waitList(
        editor,
        (list) => itemsOf(list, "document-restored").length === 1,
      );

      expect(told.items[0]).toMatchObject({
        type: "document-restored",
        actor: { id: owner.id, fullName: "Ada" },
        document: { id: documentId, title },
        count: 1,
      });
      // The viewer and the owner who restored are not told.
      const [viewerList, ownerList] = await Promise.all([
        quietList(viewer),
        quietList(owner),
      ]);

      expect(viewerList.items).toEqual([]);
      expect(ownerList.items).toEqual([]);

      // The same version again is already current: no safeguard, no notice.
      expect(await restoreTo(owner, documentId, versionId)).toBe(
        "already-current",
      );
      expect(
        itemsOf(await quietList(editor), "document-restored"),
      ).toHaveLength(1);
    },
    TEST_TIMEOUT,
  );

  test(
    "losing access, Trash and purge take the items away and leave nothing that names the document",
    async () => {
      const owner = await signUp("Ada");
      const member = await signUp("Eve");
      const title = `Vanishing ${uniqueWord()}`;
      const documentId = await createDocument(owner, title);
      const secret = uniqueWord();

      await share(owner, documentId, member, "editor");

      const { threadId } = await startThread(owner, documentId, {
        mentions: [member],
        secret,
      });

      await reply(member, documentId, threadId, uniqueWord());

      const seen = await waitList(
        owner,
        (list) => itemsOf(list, "comment-reply").length === 1,
      );
      const memberSeen = await waitList(
        member,
        (list) =>
          itemsOf(list, "mention").length === 1 &&
          itemsOf(list, "document-access").length === 1,
      );

      expect(seen.raw).toContain(title);
      expect(memberSeen.unreadCount).toBe(2);

      // Trash: the owner's and the member's items go, and the counts agree.
      await lifecycle(owner, "trash", documentId);

      for (const user of [owner, member]) {
        const list = await waitList(user, (found) => found.items.length === 0);

        expect(list.unreadCount).toBe(0);
        expect(list.raw).not.toContain(title);
        expect(await unreadCountOf(user)).toBe(0);
      }

      // Restored, the rows are read again: nothing was written or lost in
      // Trash.
      await lifecycle(owner, "restore", documentId);
      expect((await listOf(owner)).items).toHaveLength(1);
      expect((await listOf(member)).items).toHaveLength(2);

      // The owner removes the member: the member's items go, the owner's stay.
      await removeMember(owner, documentId, member);

      const lost = await waitList(member, (list) => list.items.length === 0);

      expect(lost.raw).not.toContain(title);
      expect(await unreadCountOf(member)).toBe(0);
      expect((await listOf(owner)).items).toHaveLength(1);

      // Purge: the document and every row that named it are gone.
      await lifecycle(owner, "trash", documentId);
      await lifecycle(owner, "purge", documentId);

      for (const user of [owner, member]) {
        expect(await rowsOf(user.id)).toEqual([]);
        expect((await listOf(user)).items).toEqual([]);
      }
    },
    TEST_TIMEOUT,
  );

  test(
    "a disabled type makes no row; the others still come; turned on again it comes",
    async () => {
      const owner = await signUp("Ada");
      const reader = await signUp("Rae");
      const documentId = await createDocument(owner, `Prefs ${uniqueWord()}`);

      await share(owner, documentId, reader, "viewer");
      await waitList(reader, (list) => list.unreadCount === 1);
      await disable(reader, "mention");

      const preferences = z
        .object({
          preferences: z.array(
            z.object({ type: z.string(), inApp: z.boolean() }),
          ),
        })
        .parse(
          (await readJson(reader, "/notifications/preferences")).body,
        ).preferences;

      expect(preferences.find(({ type }) => type === "mention")?.inApp).toBe(
        false,
      );
      expect(
        preferences.filter(({ inApp }) => !inApp).map(({ type }) => type),
      ).toEqual(["mention"]);

      const first = await startThread(reader, documentId, {
        secret: uniqueWord(),
      });
      const second = await startThread(owner, documentId, {
        mentions: [reader],
        secret: uniqueWord(),
      });

      // The mention is silent; a reply to the reader's own thread is not.
      await reply(owner, documentId, first.threadId, uniqueWord());
      await waitList(
        reader,
        (list) => itemsOf(list, "comment-reply").length === 1,
      );

      const quiet = await quietList(reader);

      expect(itemsOf(quiet, "mention")).toEqual([]);
      expect(second.threadId).not.toBe(first.threadId);

      const enable = await call(
        shared,
        "PUT",
        "/notifications/preferences",
        reader.token,
        { preferences: [{ type: "mention", inApp: true }] },
      );

      expect(enable.status).toBe(200);
      await startThread(owner, documentId, {
        mentions: [reader],
        secret: uniqueWord(),
      });
      await waitList(reader, (list) => itemsOf(list, "mention").length === 1);
    },
    TEST_TIMEOUT,
  );

  test(
    "a reply or a restore written while the document is in Trash makes no row, even once it is back",
    async () => {
      // The producers' queries leave Trash out (`findReplyRecipientIds`,
      // `findReadableUserIds`, `findEditorIds`), but the list hides the rows of
      // a document in Trash too, so only a restore from Trash can show a row
      // that was wrongly written. The producer is called here, in this process,
      // on a document the real backend has put in Trash.
      const owner = await signUp("Ada");
      const author = await signUp("Eve");
      const replier = await signUp("Rob");
      const documentId = await createDocument(owner, `Gap ${uniqueWord()}`);

      await share(owner, documentId, author, "editor");
      await share(owner, documentId, replier, "editor");

      const { commentId, threadId } = await startThread(author, documentId, {
        secret: uniqueWord(),
      });

      await waitList(author, (list) => list.unreadCount === 1);
      await waitList(replier, (list) => list.unreadCount === 1);
      await quietList(owner);
      await forget(owner, author, replier);

      await lifecycle(owner, "trash", documentId);

      // The three producers a document in Trash must not feed: a reply, a
      // mention (an edit that adds one) and a restore.
      const fire = async (): Promise<void> => {
        notificationProducer.onCommentWritten({
          addedMentionIds: [],
          authorId: replier.id,
          commentId,
          documentId,
          kind: "reply",
          threadId,
        });
        notificationProducer.onCommentWritten({
          addedMentionIds: [replier.id],
          authorId: author.id,
          commentId,
          documentId,
          kind: "edit",
          threadId,
        });
        notificationProducer.onDocumentRestored({
          actorId: owner.id,
          documentId,
        });
        await notificationProducer.settled();
      };

      await fire();

      for (const user of [owner, author, replier]) {
        expect(await rowsOf(user.id)).toEqual([]);
      }

      await lifecycle(owner, "restore", documentId);

      for (const list of await Promise.all(
        [owner, author, replier].map(quietList),
      )) {
        expect(list.items).toEqual([]);
      }

      // The same calls on the document that is active again do write: the
      // empty answers above are the effect of Trash, not of a dead producer.
      await fire();

      const authorList = await waitList(
        author,
        (list) => list.items.length === 2,
      );
      const replierList = await waitList(
        replier,
        (list) => list.items.length === 2,
      );

      expect(authorList.items.map(({ type }) => type).sort()).toEqual([
        "comment-reply",
        "document-restored",
      ]);
      expect(replierList.items.map(({ type }) => type).sort()).toEqual([
        "document-restored",
        "mention",
      ]);
      expect((await quietList(owner)).items).toEqual([]);
    },
    TEST_TIMEOUT,
  );

  test(
    "the retention purge of a starting backend deletes expired rows and keeps the rest",
    async () => {
      const owner = await signUp("Ada");
      const reader = await signUp("Rae");
      const documentId = await createDocument(owner, `Purge ${uniqueWord()}`);

      await share(owner, documentId, reader, "viewer");
      await waitList(reader, (list) => list.unreadCount === 1);
      await forget(reader);

      // A purge deletes every expired row of the table: hold the lock from the
      // seeding to the end of this test.
      await lockPurges();

      try {
        const seed = async (lastDays: number, readDays: null | number) => {
          const [row] = await database.client
            .insert(notificationModel)
            .values({
              type: "document-restored",
              actorId: owner.id,
              createdAt: new Date(Date.now() - lastDays * DAY),
              documentId,
              lastAt: new Date(Date.now() - lastDays * DAY),
              readAt:
                readDays === null
                  ? null
                  : new Date(Date.now() - readDays * DAY),
              userId: reader.id,
            })
            .returning({ id: notificationModel.id });

          return row?.id ?? "";
        };
        const expired = [await seed(40, 31), await seed(100, null)];
        const kept = [await seed(40, 29), await seed(80, null)];
        const second = new Backend();

        backends.push(second);

        try {
          await second.start();
          await waitFor(async () => {
            const rows = await rowsOf(reader.id);

            return !rows.some(({ id }) => expired.includes(id));
          });
        } finally {
          await second.stop();
        }

        expect((await rowsOf(reader.id)).map(({ id }) => id).sort()).toEqual(
          kept.sort(),
        );
      } finally {
        await unlockPurges();
      }
    },
    TEST_TIMEOUT,
  );

  test(
    "a gone actor leaves the item with no name; the rows go with their user",
    async () => {
      const owner = await signUp("Ada");
      const editor = await signUp("Eve");
      const viewer = await signUp("Vera");
      const documentId = await createDocument(owner, `Cleanup ${uniqueWord()}`);

      await share(owner, documentId, editor, "editor");
      await share(owner, documentId, viewer, "viewer");
      await waitList(viewer, (list) => list.unreadCount === 1);
      await startThread(editor, documentId, {
        mentions: [viewer],
        secret: uniqueWord(),
      });
      await waitList(viewer, (list) => itemsOf(list, "mention").length === 1);

      // The actor's account is deleted: the row stays and names no one.
      await database.client
        .delete(userModel)
        .where(eq(userModel.id, editor.id));
      userIds.splice(userIds.indexOf(editor.id), 1);

      const list = await listOf(viewer);

      expect(itemsOf(list, "mention")[0]?.actor).toBeNull();
      expect(list.raw).not.toContain("Eve");

      // The user's own rows go with the user (afterEach checks the table).
      expect(await rowsOf(viewer.id)).toHaveLength(2);
    },
    TEST_TIMEOUT,
  );
});
