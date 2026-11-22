import {
  COLLABORATION_FRAGMENT_NAME,
  COLLABORATION_PROTOCOL_VERSION,
  collaborationTicketResponseValidationSchema,
  CollaborationYjsMessageType,
  type DocumentContent,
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
import { afterAll, afterEach, describe, expect, test } from "bun:test";
import { inArray } from "drizzle-orm";
import * as decoding from "lib0/decoding";
import { WebsocketProvider } from "y-websocket";
import * as Y from "yjs";
import { z } from "zod";
import { config } from "~/libs/packages/config/config";
import { database } from "~/libs/packages/database/database";
import { userModel } from "~/packages/users/user.model";

// Ticket full-text-search/05: search on the real system (ADR-0018). Every
// test talks HTTP and websocket to a separate backend process
// (`bun run src/index.ts`, strict history mode on for that process only, so
// restore works; driftless_test) with y-websocket clients, so the room's
// timers, its closing write, restore and purge are the real ones, and asks
// the search through `GET /documents?q=`, as the Documents screen does.
// Users are throwaway and only their rows are deleted (documents, members
// and versions cascade). Words are random per test: the database is shared
// by every worktree, and a word another test wrote would be found too.

const BACKEND_DIRECTORY = `${import.meta.dir}/../../..`;
const ORIGIN = config.collaboration.frontendOrigin;
const WAIT = 8000;

const userIds: string[] = [];
const providers: WebsocketProvider[] = [];
const backends: Backend[] = [];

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

afterEach(async () => {
  for (const provider of providers.splice(0)) provider.destroy();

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
    email: `search-process-${crypto.randomUUID()}@example.com`,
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

type Search = {
  body: string;
  items: z.infer<typeof documentListResponseValidationSchema>["items"];
  total: number;
};

// `GET /documents?q=` as `user`, in a scope; `body` is the raw answer, for
// the checks that nothing leaked into it.
const search = async (
  backend: Backend,
  user: User,
  q: string,
  scope?: "trashed",
): Promise<Search> => {
  const parameters = new URLSearchParams({ q, pageSize: "24" });

  if (scope !== undefined) parameters.set("scope", scope);

  const response = await call(
    backend,
    "GET",
    `/documents?${parameters.toString()}`,
    user.token,
  );

  expect(response.status).toBe(200);

  const body = await response.text();
  const parsed = documentListResponseValidationSchema.parse(JSON.parse(body));

  return { body, items: parsed.items, total: parsed.total };
};

const connect = async ({
  backend,
  documentId,
  user,
}: {
  backend: Backend;
  documentId: string;
  user: User;
}) => {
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
  const provider = new WebsocketProvider(backend.wsUrl(), documentId, doc, {
    WebSocketPolyfill: OriginWebSocket,
    disableBc: true,
    params: { ticket: ticket.ticket },
    shouldReconnect: () => false,
  });
  const client = { acks: 0, doc, provider };

  provider.messageHandlers[CollaborationYjsMessageType.ACK] = (
    _encoder,
    decoder,
  ) => {
    decoding.readVarUint8Array(decoder);
    client.acks += 1;
  };
  providers.push(provider);
  await waitFor(() => provider.synced);

  return client;
};

const typeAndWaitForAck = async (
  client: Awaited<ReturnType<typeof connect>>,
  text: string,
): Promise<void> => {
  const before = client.acks;

  append(client.doc, text);
  await waitFor(() => client.acks > before);
};

const foundBy = async (
  backend: Backend,
  user: User,
  word: string,
  scope?: "trashed",
): Promise<boolean> => (await search(backend, user, word, scope)).total > 0;

describe("search on a real backend process", () => {
  test("a word typed by two clients is found after the room's write and after it closes", async () => {
    const backend = await startBackend();
    const owner = await signUp(backend, "Ada Owner");
    const editor = await signUp(backend, "Eve Editor");
    const seed = uniqueWord();
    const documentId = await createDocument(
      backend,
      owner,
      contentWith("Search plan", seed),
    );

    await share(backend, owner, documentId, editor, "editor");

    // The word stored with the document is found by its owner, deep in the
    // text: the card carries a snippet around it, not the excerpt.
    const stored = await search(backend, owner, seed);

    expect(stored.total).toBe(1);
    expect(stored.items[0]?.id).toBe(documentId);
    expect(stored.items[0]?.snippet?.text).toContain(seed);

    // Two clients edit; neither word is in the row until the room writes.
    const first = await connect({ backend, documentId, user: owner });
    const second = await connect({ backend, documentId, user: editor });
    const fromOwner = uniqueWord();
    const fromEditor = uniqueWord();

    await typeAndWaitForAck(first, `Written by the owner: ${fromOwner}`);
    await typeAndWaitForAck(second, `Written by the editor: ${fromEditor}`);
    await waitFor(
      async () =>
        (await foundBy(backend, owner, fromOwner)) &&
        (await foundBy(backend, editor, fromEditor)),
    );

    const viaEditor = await search(backend, editor, fromOwner);

    expect(viaEditor.items[0]?.id).toBe(documentId);
    expect(viaEditor.items[0]?.snippet?.text).toContain(fromOwner);

    // A change right before everyone leaves is written by the closing
    // write, not by the 2 s timer.
    const lastWord = uniqueWord();

    await typeAndWaitForAck(first, `Last words: ${lastWord}`);
    first.provider.destroy();
    second.provider.destroy();
    await waitFor(async () => await foundBy(backend, owner, lastWord));
    expect((await search(backend, owner, seed)).total).toBe(1);
  });

  test("restore changes what is found, and a shared document disappears from the member when it goes to Trash and is purged", async () => {
    const backend = await startBackend();
    const owner = await signUp(backend, "Ada Owner");
    const member = await signUp(backend, "Vera Viewer");
    const original = uniqueWord();
    const added = uniqueWord();
    const documentId = await createDocument(
      backend,
      owner,
      contentWith("Restorable", original),
    );

    await share(backend, owner, documentId, member, "viewer");

    const checkpoint = await call(
      backend,
      "POST",
      `/documents/${documentId}/versions`,
      owner.token,
      { name: "Before the new word" },
    );

    expect(checkpoint.status).toBe(201);

    const versionId = documentVersionDetailValidationSchema.parse(
      await checkpoint.json(),
    ).version.id;
    const client = await connect({ backend, documentId, user: owner });

    await typeAndWaitForAck(client, `Added after the checkpoint: ${added}`);
    await waitFor(async () => await foundBy(backend, member, added));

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

    // The restored text is found, the word typed after it is gone, for the
    // owner and for the member alike.
    for (const user of [owner, member]) {
      expect((await search(backend, user, added)).total).toBe(0);
      expect((await search(backend, user, original)).total).toBe(1);
    }

    // Trash: the member no longer finds it; the owner finds it in Trash only.
    const trashed = await call(
      backend,
      "POST",
      "/documents/trash",
      owner.token,
      {
        ids: [documentId],
      },
    );

    expect(trashed.status).toBe(200);

    const hidden = await search(backend, member, original);

    expect(hidden.total).toBe(0);
    expect(hidden.body).not.toContain(original);
    expect((await search(backend, owner, original)).total).toBe(0);
    expect((await search(backend, owner, original, "trashed")).total).toBe(1);

    // Purge removes it for good.
    const purged = await call(
      backend,
      "POST",
      "/documents/purge",
      owner.token,
      {
        ids: [documentId],
      },
    );

    expect(purged.status).toBe(204);
    expect((await search(backend, owner, original, "trashed")).total).toBe(0);
    expect((await search(backend, member, original)).total).toBe(0);
  });

  test("revoking access removes the document from the list and the snippet, and nothing of it reaches a stranger", async () => {
    const backend = await startBackend();
    const owner = await signUp(backend, "Ada Owner");
    const viewer = await signUp(backend, "Vera Viewer");
    const stranger = await signUp(backend, "Sam Stranger");
    const word = uniqueWord();
    const title = `Secret ${uniqueWord()}`;
    const documentId = await createDocument(
      backend,
      owner,
      contentWith(title, word),
    );

    await share(backend, owner, documentId, viewer, "viewer");

    const visible = await search(backend, viewer, word);

    expect(visible.total).toBe(1);
    expect(visible.items[0]?.snippet?.text).toContain(word);

    // The title is found too, by the part of the word a user would type.
    expect(
      (await search(backend, viewer, title.split(" ")[1] ?? "")).total,
    ).toBe(1);

    const strangerHits = await search(backend, stranger, word);

    expect(strangerHits.total).toBe(0);
    expect(strangerHits.items).toEqual([]);
    expect(strangerHits.body).not.toContain(word);

    const removed = await call(
      backend,
      "DELETE",
      `/documents/${documentId}/members/${viewer.id}`,
      owner.token,
    );

    expect(removed.status).toBe(204);

    for (const q of [word, title.split(" ")[1] ?? "", "Filler"]) {
      const after = await search(backend, viewer, q);

      expect(after.total).toBe(0);
      expect(after.items).toEqual([]);
      expect(after.body).not.toContain(word);
      expect(after.body).not.toContain("deep marker");
      expect(after.body).not.toContain(title);
    }

    // The owner still finds it.
    expect((await search(backend, owner, word)).total).toBe(1);
  });
});
