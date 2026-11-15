import {
  COLLABORATION_FRAGMENT_NAME,
  COLLABORATION_PROTOCOL_VERSION,
  collaborationTicketResponseValidationSchema,
  CollaborationYjsMessageType,
  type DocumentContent,
  documentCommentErrorValidationSchema,
  documentCommentListValidationSchema,
  documentCommentThreadDetailValidationSchema,
  documentContentToYXmlFragment,
  documentContentValidationSchema,
  documentListResponseValidationSchema,
  documentResponseValidationSchema,
  documentVersionDetailValidationSchema,
  documentVersionRestorePreparationValidationSchema,
  encodeCollaborationState,
  getDocumentSchemaVersion,
  sanitizeDocumentContent,
} from "@shared/index";
import { type Socket, type TCPSocketListener } from "bun";
import { afterAll, afterEach, describe, expect, test } from "bun:test";
import { eq, inArray } from "drizzle-orm";
import * as decoding from "lib0/decoding";
import { WebsocketProvider } from "y-websocket";
import * as Y from "yjs";
import { z } from "zod";
import { config } from "~/libs/packages/config/config";
import { database } from "~/libs/packages/database/database";
import { documentCommentThreadModel } from "~/packages/document-comments/document-comment-thread.model";
import { documentCommentModel } from "~/packages/document-comments/document-comment.model";
import { documentVersionModel } from "~/packages/document-versions/document-version.model";
import { documentModel } from "~/packages/documents/document.model";
import { userModel } from "~/packages/users/user.model";

// Ticket comments/06: comments on the real system (ADR-0019). Every test
// talks HTTP and websocket to a separate backend process (`bun run
// src/index.ts`, strict history mode on for that process only, so restore
// works; driftless_test) with y-websocket clients, so the room's COMMENTS
// notice, its closing on Trash and revocation, restore and purge are the
// real ones. A TCP relay cuts a connection without a close frame. Users are
// throwaway and only their rows are deleted (documents, threads, comments
// and versions cascade). Texts are random per test: the database is shared
// by every worktree.

const BACKEND_DIRECTORY = `${import.meta.dir}/../../..`;
const ORIGIN = config.collaboration.frontendOrigin;
const WAIT = 8000;

const userIds: string[] = [];
const providers: WebsocketProvider[] = [];
const backends: Backend[] = [];
const proxies: DroppableProxy[] = [];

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

  public wsUrl(port = this.port): string {
    return `ws://127.0.0.1:${port}/collaboration/yjs`;
  }
}

afterEach(async () => {
  for (const provider of providers.splice(0)) provider.destroy();

  for (const proxy of proxies.splice(0)) proxy.stop();

  for (const backend of backends.splice(0)) await backend.stop();

  const ids = userIds.splice(0);

  if (ids.length > 0) {
    await database.client.delete(userModel).where(inArray(userModel.id, ids));
  }
});

afterAll(async () => {
  for (const backend of backends.splice(0)) await backend.stop();
});

const startBackend = async (): Promise<Backend> => {
  const backend = new Backend();

  backends.push(backend);
  await backend.start();

  return backend;
};

type User = { id: string; token: string };

const call = async (
  backend: Backend,
  method: "DELETE" | "GET" | "POST" | "PUT",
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

const signUp = async (backend: Backend, name: string): Promise<User> => {
  const response = await call(backend, "POST", "/auth/sign-up", undefined, {
    fullName: name,
    email: `comments-process-${crypto.randomUUID()}@example.com`,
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

  return { id: body.user.id, token: body.session.token };
};

// A word that no other row of the shared database holds: letters first, so
// the tokenizer keeps it whole.
const uniqueWord = (): string => `zq${crypto.randomUUID().replaceAll("-", "")}`;

const paragraph = (text: string) => ({
  type: "paragraph",
  content: [{ type: "text", text }],
});

// A title heading, many paragraphs of filler and the word in the middle of
// the text, far past the 160-character excerpt.
const contentWith = (title: string, word: string): DocumentContent =>
  sanitizeDocumentContent(
    documentContentValidationSchema.parse({
      type: "doc",
      content: [
        {
          type: "heading",
          attrs: { level: 1 },
          content: [{ type: "text", text: title }],
        },
        ...Array.from({ length: 30 }, (_, index) =>
          paragraph(`Filler paragraph ${index} about nothing in particular.`),
        ),
        paragraph(`The deep marker ${word} sits here in the middle.`),
        ...Array.from({ length: 10 }, (_, index) =>
          paragraph(`Trailing paragraph ${index} that goes on and on.`),
        ),
      ],
    }),
  );

const fragmentOf = (doc: Y.Doc): Y.XmlFragment =>
  doc.getXmlFragment(COLLABORATION_FRAGMENT_NAME);

const append = (doc: Y.Doc, text: string): void => {
  const element = new Y.XmlElement("paragraph");

  element.insert(0, [new Y.XmlText(text)]);
  fragmentOf(doc).insert(fragmentOf(doc).length, [element]);
};

const createDocument = async (
  backend: Backend,
  owner: User,
  content: DocumentContent,
): Promise<string> => {
  const doc = new Y.Doc();

  documentContentToYXmlFragment(content, fragmentOf(doc));

  const response = await call(backend, "POST", "/documents", owner.token, {
    state: encodeCollaborationState(Y.encodeStateAsUpdate(doc)),
  });

  expect(response.status).toBe(201);

  return documentResponseValidationSchema.parse(await response.json()).id;
};

const share = async (
  backend: Backend,
  owner: User,
  documentId: string,
  user: User,
  role: "editor" | "viewer",
): Promise<void> => {
  const link = await call(
    backend,
    "PUT",
    `/documents/${documentId}/share-link`,
    owner.token,
    { role },
  );
  const { token } = z.object({ token: z.string() }).parse(await link.json());
  const joined = await call(
    backend,
    "POST",
    `/share-links/${token}/join`,
    user.token,
  );

  expect(joined.status).toBe(200);
};

type Pair = {
  client?: Socket<Pair>;
  pending: Uint8Array[];
  upstream?: Socket<Pair>;
};

// A TCP relay between a client and the backend that can cut every
// connection without a close frame (a dropped network).
class DroppableProxy {
  public readonly port: number;

  private readonly listener: TCPSocketListener<Pair>;

  private readonly pairs = new Set<Pair>();

  public constructor(target: number) {
    this.listener = Bun.listen<Pair>({
      hostname: "127.0.0.1",
      port: 0,
      socket: {
        open: (client) => {
          const pair: Pair = { client, pending: [] };

          client.data = pair;
          this.pairs.add(pair);
          void Bun.connect<Pair>({
            hostname: "127.0.0.1",
            port: target,
            data: pair,
            socket: {
              open: (upstream) => {
                pair.upstream = upstream;

                for (const chunk of pair.pending.splice(0)) {
                  upstream.write(chunk);
                }
              },
              data: (_upstream, chunk) => {
                pair.client?.write(chunk);
              },
              close: () => {
                pair.client?.end();
              },
              error: () => {},
            },
          });
        },
        data: (client, chunk) => {
          const pair = client.data;
          const copy = new Uint8Array(chunk);

          if (pair.upstream === undefined) pair.pending.push(copy);
          else pair.upstream.write(copy);
        },
        close: (client) => {
          client.data.upstream?.end();
        },
        error: () => {},
      },
    });
    this.port = this.listener.port;
    proxies.push(this);
  }

  public sever(): void {
    for (const pair of this.pairs) {
      pair.client?.terminate();
      pair.upstream?.terminate();
    }

    this.pairs.clear();
  }

  public stop(): void {
    this.sever();
    this.listener.stop(true);
  }
}

type Notice = { deleted: boolean; threadId: string; version: number };

type Client = {
  closes: number[];
  doc: Y.Doc;
  notices: Notice[];
  provider: WebsocketProvider;
};

const connect = async ({
  backend,
  documentId,
  user,
  viaPort,
}: {
  backend: Backend;
  documentId: string;
  user: User;
  viaPort?: number;
}): Promise<Client> => {
  const response = await call(
    backend,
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
  const doc = new Y.Doc();
  const provider = new WebsocketProvider(
    backend.wsUrl(viaPort),
    documentId,
    doc,
    {
      WebSocketPolyfill: OriginWebSocket,
      disableBc: true,
      params: { ticket: ticket.ticket },
      shouldReconnect: () => false,
    },
  );
  const client: Client = { closes: [], doc, notices: [], provider };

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
    const threadId = decoding.readVarString(decoder);
    const version = decoding.readVarUint(decoder);
    const flags = decoding.readVarUint(decoder);

    client.notices.push({ deleted: (flags & 1) === 1, threadId, version });
  };
  provider.on("connection-close", (event) => {
    if (event !== null) client.closes.push(event.code);
  });
  providers.push(provider);
  await waitFor(() => provider.synced);

  return client;
};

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

const commentsPath = (documentId: string): string =>
  `/documents/${documentId}/comments`;

const startThread = async (
  backend: Backend,
  user: User,
  documentId: string,
  overrides: Record<string, unknown> = {},
): Promise<Response> =>
  await call(backend, "POST", commentsPath(documentId), user.token, {
    requestId: crypto.randomUUID(),
    generation: await generationOf(documentId),
    anchor: { start: position(), end: position() },
    quote: "the quote",
    body: "First comment",
    ...overrides,
  });

const createThread = async (
  backend: Backend,
  user: User,
  documentId: string,
  overrides: Record<string, unknown> = {},
) => {
  const response = await startThread(backend, user, documentId, overrides);

  expect(response.status).toBe(201);

  return documentCommentThreadDetailValidationSchema.parse(
    await response.json(),
  );
};

const reply = async (
  backend: Backend,
  user: User,
  documentId: string,
  threadId: string,
  body = "A reply",
): Promise<Response> =>
  await call(
    backend,
    "POST",
    `${commentsPath(documentId)}/${threadId}/comments`,
    user.token,
    { requestId: crypto.randomUUID(), body },
  );

const listThreads = async (
  backend: Backend,
  user: User,
  documentId: string,
) => {
  const response = await call(
    backend,
    "GET",
    commentsPath(documentId),
    user.token,
  );

  expect(response.status).toBe(200);

  return documentCommentListValidationSchema.parse(await response.json());
};

const errorCode = async (response: Response): Promise<string> =>
  documentCommentErrorValidationSchema.parse(await response.json()).code;

const hasNotice = (client: Client, threadId: string, version: number) =>
  client.notices.some(
    (notice) => notice.threadId === threadId && notice.version >= version,
  );

const restoreTo = async (
  backend: Backend,
  owner: User,
  documentId: string,
  versionId: string,
): Promise<void> => {
  const preparationResponse = await call(
    backend,
    "POST",
    `/documents/${documentId}/versions/restore-preparation`,
    owner.token,
  );

  expect(preparationResponse.status).toBe(200);

  const preparation = documentVersionRestorePreparationValidationSchema.parse(
    await preparationResponse.json(),
  );
  const restored = await call(
    backend,
    "POST",
    `/documents/${documentId}/versions/${versionId}/restore`,
    owner.token,
    { token: preparation.token, operationId: crypto.randomUUID() },
  );

  expect(restored.status).toBe(200);
};

const checkpoint = async (
  backend: Backend,
  owner: User,
  documentId: string,
  name: string,
): Promise<string> => {
  const response = await call(
    backend,
    "POST",
    `/documents/${documentId}/versions`,
    owner.token,
    { name },
  );

  expect(response.status).toBe(201);

  return documentVersionDetailValidationSchema.parse(await response.json())
    .version.id;
};

// Seeds rows directly, to reach a limit without hundreds of requests (the
// writes are limited to 30 a minute per user).
const seedThreads = async ({
  authorId,
  count,
  documentId,
  status,
}: {
  authorId: string;
  count: number;
  documentId: string;
  status: "open" | "resolved";
}): Promise<string[]> => {
  const generation = await generationOf(documentId);
  const anchor = new Uint8Array(Buffer.from(position(), "base64"));
  const threadIds: string[] = [];

  for (let offset = 0; offset < count; offset += 100) {
    const rows = Array.from({ length: Math.min(100, count - offset) }, () => ({
      id: crypto.randomUUID(),
      documentId,
      generation,
      anchorStart: anchor,
      anchorEnd: anchor,
      quote: "seed",
      status,
      authorId,
      requestId: crypto.randomUUID(),
    }));

    await database.client.insert(documentCommentThreadModel).values(rows);
    await database.client.insert(documentCommentModel).values(
      rows.map((row) => ({
        threadId: row.id,
        authorId,
        body: "seed",
        requestId: row.requestId,
      })),
    );
    threadIds.push(...rows.map((row) => row.id));
  }

  return threadIds;
};

const countThreads = async (documentId: string): Promise<number> =>
  (
    await database.client
      .select({ id: documentCommentThreadModel.id })
      .from(documentCommentThreadModel)
      .where(eq(documentCommentThreadModel.documentId, documentId))
  ).length;

const countComments = async (threadIds: string[]): Promise<number> =>
  (
    await database.client
      .select({ id: documentCommentModel.id })
      .from(documentCommentModel)
      .where(inArray(documentCommentModel.threadId, threadIds))
  ).length;

const searchTotal = async (
  backend: Backend,
  user: User,
  q: string,
): Promise<number> => {
  const response = await call(
    backend,
    "GET",
    `/documents?${new URLSearchParams({ q }).toString()}`,
    user.token,
  );

  expect(response.status).toBe(200);

  return documentListResponseValidationSchema.parse(await response.json())
    .total;
};

describe("comments on a real backend process", () => {
  test("owner, editor and viewer comment; every open member gets notice 5 and reads the thread", async () => {
    const backend = await startBackend();
    const owner = await signUp(backend, "Ada Owner");
    const editor = await signUp(backend, "Eve Editor");
    const viewer = await signUp(backend, "Vera Viewer");
    const documentId = await createDocument(
      backend,
      owner,
      contentWith("Comments plan", uniqueWord()),
    );

    await share(backend, owner, documentId, editor, "editor");
    await share(backend, owner, documentId, viewer, "viewer");

    const clients = {
      owner: await connect({ backend, documentId, user: owner }),
      editor: await connect({ backend, documentId, user: editor }),
      viewer: await connect({ backend, documentId, user: viewer }),
    };

    // The owner starts a thread: all three, the author included, are told.
    const thread = await createThread(backend, owner, documentId);

    for (const client of Object.values(clients)) {
      await waitFor(() => hasNotice(client, thread.id, 1));
    }

    // A notice carries no text: the thread is read with a request.
    const read = await call(
      backend,
      "GET",
      `${commentsPath(documentId)}/${thread.id}`,
      viewer.token,
    );

    expect(read.status).toBe(200);
    expect(
      documentCommentThreadDetailValidationSchema.parse(await read.json())
        .comments[0]?.body,
    ).toBe("First comment");

    // A viewer replies and the others hear it; an editor starts a thread.
    const viewerReply = await reply(backend, viewer, documentId, thread.id);

    expect(viewerReply.status).toBe(201);
    await waitFor(() => hasNotice(clients.owner, thread.id, 2));
    await waitFor(() => hasNotice(clients.editor, thread.id, 2));

    const second = await createThread(backend, editor, documentId);

    await waitFor(() => hasNotice(clients.viewer, second.id, 1));

    // The owner resolves; the notice follows and the open list shrinks.
    const resolved = await call(
      backend,
      "POST",
      `${commentsPath(documentId)}/${thread.id}/resolve`,
      owner.token,
    );

    expect(resolved.status).toBe(200);
    await waitFor(() => hasNotice(clients.viewer, thread.id, 3));
    expect(
      (await listThreads(backend, viewer, documentId)).threads.map(
        ({ id }) => id,
      ),
    ).toEqual([second.id]);

    // Deleting the thread is a "deleted" notice.
    const deleted = await call(
      backend,
      "DELETE",
      `${commentsPath(documentId)}/${second.id}/comments/${second.comments[0]?.id}`,
      owner.token,
    );

    expect(deleted.status).toBe(204);
    await waitFor(() =>
      clients.viewer.notices.some(
        (notice) => notice.threadId === second.id && notice.deleted,
      ),
    );
    expect(clients.viewer.closes).toEqual([]);
  });

  test("a cut connection misses notices, and the list after reconnecting holds everything", async () => {
    const backend = await startBackend();
    const owner = await signUp(backend, "Ada Owner");
    const viewer = await signUp(backend, "Vera Viewer");
    const documentId = await createDocument(
      backend,
      owner,
      contentWith("Reconnect", uniqueWord()),
    );

    await share(backend, owner, documentId, viewer, "viewer");

    const proxy = new DroppableProxy(backend.port);
    const before = await connect({
      backend,
      documentId,
      user: viewer,
      viaPort: proxy.port,
    });
    const first = await createThread(backend, owner, documentId);

    await waitFor(() => hasNotice(before, first.id, 1));
    proxy.sever();
    await waitFor(() => !before.provider.wsconnected);

    const missed = await createThread(backend, owner, documentId);

    await Bun.sleep(200);
    expect(before.notices.map(({ threadId }) => threadId)).toEqual([first.id]);

    // The new connection gets no replay; the full list is what catches up.
    const after = await connect({ backend, documentId, user: viewer });
    const list = await listThreads(backend, viewer, documentId);

    expect(list.threads.map(({ id }) => id).sort()).toEqual(
      [first.id, missed.id].sort(),
    );

    const third = await createThread(backend, owner, documentId);

    await waitFor(() => hasNotice(after, third.id, 1));
  });

  test("restore changes the generation: creating with the old one is 409, old threads stay", async () => {
    const backend = await startBackend();
    const owner = await signUp(backend, "Ada Owner");
    const editor = await signUp(backend, "Eve Editor");
    const documentId = await createDocument(
      backend,
      owner,
      contentWith("Restorable", uniqueWord()),
    );

    await share(backend, owner, documentId, editor, "editor");

    const oldGeneration = await generationOf(documentId);
    const versionId = await checkpoint(backend, owner, documentId, "Before");
    const thread = await createThread(backend, editor, documentId);

    // The document must differ from the version, or restore is a no-op.
    const typed = uniqueWord();
    const client = await connect({ backend, documentId, user: owner });
    const added = new Y.XmlElement("paragraph");

    added.insert(0, [new Y.XmlText(`typed ${typed}`)]);
    client.doc.getXmlFragment(COLLABORATION_FRAGMENT_NAME).insert(0, [added]);
    await waitFor(async () => (await searchTotal(backend, owner, typed)) > 0);

    await restoreTo(backend, owner, documentId, versionId);

    const newGeneration = await generationOf(documentId);

    expect(newGeneration).not.toBe(oldGeneration);

    const list = await listThreads(backend, editor, documentId);

    expect(list.generation).toBe(newGeneration);
    expect(list.threads.map(({ id }) => id)).toEqual([thread.id]);
    expect(list.threads[0]?.generation).toBe(oldGeneration);

    const stale = await startThread(backend, editor, documentId, {
      generation: oldGeneration,
    });

    expect(stale.status).toBe(409);
    expect(await errorCode(stale)).toBe("generation-changed");

    // A reply to an old thread works; a new thread names the new generation.
    expect((await reply(backend, editor, documentId, thread.id)).status).toBe(
      201,
    );
    expect((await createThread(backend, editor, documentId)).generation).toBe(
      newGeneration,
    );
  });

  test("Trash is 404 for everyone and tells no one; restore from Trash brings the threads back; purge removes the rows", async () => {
    const backend = await startBackend();
    const owner = await signUp(backend, "Ada Owner");
    const viewer = await signUp(backend, "Vera Viewer");
    const documentId = await createDocument(
      backend,
      owner,
      contentWith("Trashable", uniqueWord()),
    );

    await share(backend, owner, documentId, viewer, "viewer");

    const thread = await createThread(backend, viewer, documentId);
    const client = await connect({ backend, documentId, user: viewer });
    const trashed = await call(
      backend,
      "POST",
      "/documents/trash",
      owner.token,
      { ids: [documentId] },
    );

    expect(trashed.status).toBe(204);
    await waitFor(() => client.closes.includes(4410));

    const noticesAtClose = client.notices.length;

    for (const user of [owner, viewer]) {
      for (const response of [
        await call(backend, "GET", commentsPath(documentId), user.token),
        await call(
          backend,
          "GET",
          `${commentsPath(documentId)}/${thread.id}`,
          user.token,
        ),
        await startThread(backend, user, documentId),
        await reply(backend, user, documentId, thread.id),
      ]) {
        expect(response.status).toBe(404);
      }
    }

    await Bun.sleep(200);
    expect(client.notices.length).toBe(noticesAtClose);

    // Rows are kept in Trash and come back with the document.
    expect(await countThreads(documentId)).toBe(1);

    const restored = await call(
      backend,
      "POST",
      "/documents/restore",
      owner.token,
      { ids: [documentId] },
    );

    expect(restored.status).toBe(204);
    expect(
      (await listThreads(backend, owner, documentId)).threads.map(
        ({ id }) => id,
      ),
    ).toEqual([thread.id]);

    // Trash again and purge: no thread and no comment is left.
    await call(backend, "POST", "/documents/trash", owner.token, {
      ids: [documentId],
    });

    const purged = await call(
      backend,
      "POST",
      "/documents/purge",
      owner.token,
      { ids: [documentId] },
    );

    expect(purged.status).toBe(204);
    expect(await countThreads(documentId)).toBe(0);
    expect(await countComments([thread.id])).toBe(0);
  });

  test("revoking a member closes the connection with 4403 and the comments are 404 to them", async () => {
    const backend = await startBackend();
    const owner = await signUp(backend, "Ada Owner");
    const viewer = await signUp(backend, "Vera Viewer");
    const stranger = await signUp(backend, "Sam Stranger");
    const secret = uniqueWord();
    const documentId = await createDocument(
      backend,
      owner,
      contentWith("Revocable", uniqueWord()),
    );

    await share(backend, owner, documentId, viewer, "viewer");

    const thread = await createThread(backend, owner, documentId, {
      body: `Confidential ${secret}`,
      quote: `quote ${secret}`,
    });
    const client = await connect({ backend, documentId, user: viewer });

    expect(
      (await listThreads(backend, viewer, documentId)).threads,
    ).toHaveLength(1);

    const removed = await call(
      backend,
      "DELETE",
      `/documents/${documentId}/members/${viewer.id}`,
      owner.token,
    );

    expect(removed.status).toBe(204);
    await waitFor(() => client.closes.includes(4403));

    for (const user of [viewer, stranger]) {
      for (const response of [
        await call(backend, "GET", commentsPath(documentId), user.token),
        await call(
          backend,
          "GET",
          `${commentsPath(documentId)}/${thread.id}`,
          user.token,
        ),
        await startThread(backend, user, documentId),
        await reply(backend, user, documentId, thread.id),
      ]) {
        expect(response.status).toBe(404);
        expect(await response.text()).not.toContain(secret);
      }
    }

    expect(
      (await listThreads(backend, owner, documentId)).threads,
    ).toHaveLength(1);
  });

  test("limits: open threads, total threads, comments in a thread, body size, rate", async () => {
    const backend = await startBackend();
    const owner = await signUp(backend, "Ada Owner");
    const editor = await signUp(backend, "Eve Editor");
    const documentId = await createDocument(
      backend,
      owner,
      contentWith("Limits", uniqueWord()),
    );

    await share(backend, owner, documentId, editor, "editor");

    // 200 open threads: the 201st is refused; resolving one frees a place,
    // and reopening past the limit is refused too.
    const open = await seedThreads({
      authorId: owner.id,
      count: 200,
      documentId,
      status: "open",
    });
    const full = await startThread(backend, editor, documentId);

    expect(full.status).toBe(409);
    expect(await errorCode(full)).toBe("thread-limit");
    expect(await countThreads(documentId)).toBe(200);

    const resolve = await call(
      backend,
      "POST",
      `${commentsPath(documentId)}/${open[0]}/resolve`,
      owner.token,
    );

    expect(resolve.status).toBe(200);
    expect((await startThread(backend, editor, documentId)).status).toBe(201);

    const reopen = await call(
      backend,
      "POST",
      `${commentsPath(documentId)}/${open[0]}/reopen`,
      owner.token,
    );

    expect(reopen.status).toBe(409);
    expect(await errorCode(reopen)).toBe("thread-limit");

    // 1000 threads in all, on a document of its own.
    const crowded = await createDocument(
      backend,
      owner,
      contentWith("Crowded", uniqueWord()),
    );

    await seedThreads({
      authorId: owner.id,
      count: 1000,
      documentId: crowded,
      status: "resolved",
    });

    const total = await startThread(backend, owner, crowded);

    expect(total.status).toBe(409);
    expect(await errorCode(total)).toBe("total-limit");

    // 100 comments in a thread.
    const roomy = await createDocument(
      backend,
      owner,
      contentWith("Roomy", uniqueWord()),
    );
    const [threadId] = await seedThreads({
      authorId: owner.id,
      count: 1,
      documentId: roomy,
      status: "open",
    });

    await database.client.insert(documentCommentModel).values(
      Array.from({ length: 99 }, (_, index) => ({
        threadId: threadId ?? "",
        authorId: owner.id,
        body: `filler ${index}`,
        requestId: crypto.randomUUID(),
      })),
    );

    const overflow = await reply(backend, owner, roomy, threadId ?? "");

    expect(overflow.status).toBe(409);
    expect(await errorCode(overflow)).toBe("comment-limit");

    // A body over 16 KiB is 413 before it is read; a bad anchor is 422.
    expect(
      (
        await startThread(backend, owner, roomy, {
          body: "x".repeat(17 * 1024),
        })
      ).status,
    ).toBe(413);
    expect(
      (
        await startThread(backend, owner, roomy, {
          anchor: { start: "AAAA", end: position() },
        })
      ).status,
    ).toBe(422);

    // 30 writes a minute per user: a burst of replies meets a 429.
    const rate = await createDocument(
      backend,
      owner,
      contentWith("Rate", uniqueWord()),
    );
    const base = await createThread(backend, owner, rate);
    let limited: Response | null = null;

    for (let attempt = 0; attempt < 40 && limited === null; attempt += 1) {
      const response = await reply(backend, owner, rate, base.id);

      if (response.status === 429) limited = response;
      else expect(response.status).toBe(201);
    }

    expect(limited).not.toBeNull();
    expect(limited?.headers.get("retry-after")).toBe("2");
  }, 30_000);

  test("no text of a comment or its quote reaches content, history, search or an inaccessible answer", async () => {
    const backend = await startBackend();
    const owner = await signUp(backend, "Ada Owner");
    const viewer = await signUp(backend, "Vera Viewer");
    const body = uniqueWord();
    const quote = uniqueWord();
    const typed = uniqueWord();
    const documentId = await createDocument(
      backend,
      owner,
      contentWith("Leaky", uniqueWord()),
    );

    await share(backend, owner, documentId, viewer, "viewer");

    const thread = await createThread(backend, viewer, documentId, {
      body: `viewer says ${body}`,
      quote: `selected ${quote}`,
    });

    expect(
      (await reply(backend, owner, documentId, thread.id, `owner ${body}`))
        .status,
    ).toBe(201);

    // A room write and a checkpoint happen after the comments exist.
    const client = await connect({ backend, documentId, user: owner });
    const paragraphElement = new Y.XmlElement("paragraph");

    paragraphElement.insert(0, [new Y.XmlText(`typed ${typed}`)]);
    client.doc
      .getXmlFragment(COLLABORATION_FRAGMENT_NAME)
      .insert(0, [paragraphElement]);
    await waitFor(async () => (await searchTotal(backend, owner, typed)) > 0);

    const versionId = await checkpoint(backend, owner, documentId, "Named");

    client.provider.destroy();
    await Bun.sleep(300);

    const [row] = await database.client
      .select()
      .from(documentModel)
      .where(eq(documentModel.id, documentId));
    const versions = await database.client
      .select()
      .from(documentVersionModel)
      .where(eq(documentVersionModel.documentId, documentId));
    const state = row?.collaborationState;
    const stored = JSON.stringify({
      ...row,
      collaborationState: state ? Buffer.from(state).toString("latin1") : null,
      versions: versions.map((version) => JSON.stringify(version)),
    });

    expect(row).toBeDefined();
    expect(versions.length).toBeGreaterThan(0);
    expect(stored).toContain(typed);

    for (const text of [body, quote]) {
      expect(stored).not.toContain(text);
      expect(await searchTotal(backend, owner, text)).toBe(0);
      expect(await searchTotal(backend, viewer, text)).toBe(0);
    }

    for (const path of [
      `/documents/${documentId}`,
      `/documents/${documentId}/versions`,
      `/documents/${documentId}/versions/${versionId}`,
      "/documents",
    ]) {
      const text = await (
        await call(backend, "GET", path, viewer.token)
      ).text();

      expect(text).not.toContain(body);
      expect(text).not.toContain(quote);
    }

    // The comment's text is only in the comments routes.
    const listText = await (
      await call(backend, "GET", commentsPath(documentId), owner.token)
    ).text();

    expect(listText).toContain(quote);
    expect(listText).toContain(body);
  });
});
