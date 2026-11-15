import {
  COLLABORATION_FRAGMENT_NAME,
  COLLABORATION_PROTOCOL_VERSION,
  CollaborationCloseCode,
  collaborationTicketResponseValidationSchema,
  CollaborationYjsMessageType,
  type DocumentContent,
  documentContentToYXmlFragment,
  documentContentValidationSchema,
  documentResponseValidationSchema,
  documentVersionDetailValidationSchema,
  documentVersionListValidationSchema,
  documentVersionRestorePreparationValidationSchema,
  documentVersionRestoreResultValidationSchema,
  encodeCollaborationState,
  sanitizeDocumentContent,
  getDocumentSchemaVersion,
  yXmlFragmentToDocumentContent,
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
import { documentVersionModel } from "~/packages/document-versions/document-version.model";
import { documentModel } from "~/packages/documents/document.model";
import { userModel } from "~/packages/users/user.model";

// Ticket version-history/07: the history and restore scenario on the real
// system. Every test talks HTTP and websocket to a separate backend process
// (`bun run src/index.ts`, strict history mode on for that process only,
// driftless_test) with y-websocket clients, so timers, sockets, the process
// registry and a restart are the real ones. Hand-carried messages and fake
// rooms live in collaboration-restore.test.ts; nothing here is a jsdom or
// in-process stand-in. Each test names its event order; users are throwaway
// and only their rows are deleted (documents and versions cascade).

const BACKEND_DIRECTORY = `${import.meta.dir}/../../..`;
const ORIGIN = config.collaboration.frontendOrigin;
const WAIT = 8000;

const userIds: string[] = [];
const providers: WebsocketProvider[] = [];
const proxies: DroppableProxy[] = [];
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

  public async restart(): Promise<void> {
    await this.stop();
    await this.start();
  }

  public wsUrl(port = this.port): string {
    return `ws://127.0.0.1:${port}/collaboration/yjs`;
  }
}

// A TCP relay between a client and the backend that can cut every
// connection without a close frame (a dropped network) or hold the client's
// bytes and let them through later (a message that arrives late).
class DroppableProxy {
  public readonly port: number;

  private held: { chunk: Uint8Array; pair: Pair }[] | null = null;

  private readonly listener: TCPSocketListener<Pair>;

  private readonly pairs = new Set<Pair>();

  public constructor(target: number) {
    const forward = (pair: Pair, chunk: Uint8Array): void => {
      if (pair.upstream === undefined) pair.pending.push(chunk);
      else pair.upstream.write(chunk);
    };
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
          const copy = new Uint8Array(chunk);
          if (this.held === null) forward(client.data, copy);
          else this.held.push({ chunk: copy, pair: client.data });
        },
        close: (client) => {
          client.data.upstream?.end();
        },
        error: () => {},
      },
    });
    this.port = this.listener.port;
    this.forward = forward;
    proxies.push(this);
  }

  private readonly forward: (pair: Pair, chunk: Uint8Array) => void;

  public hold(): void {
    this.held = [];
  }

  public release(): void {
    const queued = this.held ?? [];
    this.held = null;
    for (const { chunk, pair } of queued) this.forward(pair, chunk);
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

type Pair = {
  client?: Socket<Pair>;
  pending: Uint8Array[];
  upstream?: Socket<Pair>;
};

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

const startBackend = async (): Promise<Backend> => {
  const backend = new Backend();
  backends.push(backend);
  await backend.start();
  return backend;
};

type User = { id: string; token: string };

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

const signUp = async (backend: Backend, name: string): Promise<User> => {
  const response = await call(backend, "POST", "/auth/sign-up", undefined, {
    fullName: name,
    email: `history-process-${crypto.randomUUID()}@example.com`,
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

const paragraphNode = (text: string, bold = false) => ({
  type: "paragraph",
  content: [
    {
      type: "text",
      text,
      ...(bold ? { marks: [{ type: "bold" }] } : {}),
    },
  ],
});

const cell = (type: "tableCell" | "tableHeader", text: string) => ({
  type,
  attrs: { colspan: 1, rowspan: 1, colwidth: null },
  content: [paragraphNode(text)],
});

// Rich text and a table, so a restore carries more than plain paragraphs.
const richContent = (): DocumentContent =>
  sanitizeDocumentContent(
    documentContentValidationSchema.parse({
      type: "doc",
      content: [
        {
          type: "heading",
          attrs: { level: 1 },
          content: [{ type: "text", text: "Plan" }],
        },
        paragraphNode("alpha", true),
        {
          type: "table",
          content: [
            {
              type: "tableRow",
              content: [
                cell("tableHeader", "Item"),
                cell("tableHeader", "Qty"),
              ],
            },
            {
              type: "tableRow",
              content: [cell("tableCell", "apples"), cell("tableCell", "3")],
            },
          ],
        },
      ],
    }),
  );

const fragmentOf = (doc: Y.Doc): Y.XmlFragment =>
  doc.getXmlFragment(COLLABORATION_FRAGMENT_NAME);

const textOf = (doc: Y.Doc): string =>
  JSON.stringify(yXmlFragmentToDocumentContent(fragmentOf(doc)));

const append = (doc: Y.Doc, text: string): void => {
  const element = new Y.XmlElement("paragraph");
  element.insert(0, [new Y.XmlText(text)]);
  fragmentOf(doc).insert(fragmentOf(doc).length, [element]);
};

const createDocument = async (
  backend: Backend,
  owner: User,
  content = richContent(),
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

const requestTicket = async (
  backend: Backend,
  user: User,
  documentId: string,
  extra: { expectedGeneration?: string; protocolVersion?: number } = {
    protocolVersion: COLLABORATION_PROTOCOL_VERSION,
  },
): Promise<Response> =>
  await call(
    backend,
    "POST",
    `/documents/${documentId}/collaboration-ticket`,
    user.token,
    { schemaVersion: getDocumentSchemaVersion(), ...extra },
  );

type Client = {
  acks: number;
  closes: number[];
  doc: Y.Doc;
  generation: string;
  provider: WebsocketProvider;
};

const connect = async ({
  backend,
  documentId,
  doc = new Y.Doc(),
  expectedGeneration,
  user,
  viaPort,
}: {
  backend: Backend;
  doc?: Y.Doc;
  documentId: string;
  expectedGeneration?: string;
  user: User;
  viaPort?: number;
}): Promise<Client> => {
  const response = await requestTicket(backend, user, documentId, {
    protocolVersion: COLLABORATION_PROTOCOL_VERSION,
    ...(expectedGeneration === undefined ? {} : { expectedGeneration }),
  });
  expect(response.status).toBe(200);
  const ticket = collaborationTicketResponseValidationSchema.parse(
    await response.json(),
  );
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
  const client: Client = {
    acks: 0,
    closes: [],
    doc,
    generation: ticket.generation,
    provider,
  };
  provider.messageHandlers[CollaborationYjsMessageType.ACK] = (
    _encoder,
    decoder,
  ) => {
    decoding.readVarUint8Array(decoder);
    client.acks += 1;
  };
  provider.on("connection-close", (event) => {
    if (event !== null) client.closes.push(event.code);
  });
  providers.push(provider);
  await waitFor(() => provider.synced);
  return client;
};

// Types into a client's Y.Doc and waits for the room's acknowledgement of
// that change (an earlier acknowledgement, such as the join's, is not it).
const typeAndWaitForAck = async (
  client: Client,
  text: string,
): Promise<void> => {
  const before = client.acks;
  append(client.doc, text);
  await waitFor(() => client.acks > before);
};

const readRow = async (id: string) => {
  const [row] = await database.client
    .select()
    .from(documentModel)
    .where(eq(documentModel.id, id));
  if (row === undefined) throw new Error("The document row is missing.");
  return row;
};

const readVersionRows = async (id: string) =>
  await database.client
    .select()
    .from(documentVersionModel)
    .where(eq(documentVersionModel.documentId, id));

const listVersions = async (
  backend: Backend,
  user: User,
  documentId: string,
) => {
  const response = await call(
    backend,
    "GET",
    `/documents/${documentId}/versions?pageSize=50`,
    user.token,
  );
  expect(response.status).toBe(200);
  return documentVersionListValidationSchema.parse(await response.json());
};

const detail = async (
  backend: Backend,
  user: User,
  documentId: string,
  versionId: string,
) => {
  const response = await call(
    backend,
    "GET",
    `/documents/${documentId}/versions/${versionId}`,
    user.token,
  );
  expect(response.status).toBe(200);
  return documentVersionDetailValidationSchema.parse(await response.json());
};

const nameCheckpoint = async (
  backend: Backend,
  user: User,
  documentId: string,
  name: string,
): Promise<string> => {
  const response = await call(
    backend,
    "POST",
    `/documents/${documentId}/versions`,
    user.token,
    { name },
  );
  expect(response.status).toBe(201);
  return documentVersionDetailValidationSchema.parse(await response.json())
    .version.id;
};

const prepare = async (backend: Backend, user: User, documentId: string) => {
  const response = await call(
    backend,
    "POST",
    `/documents/${documentId}/versions/restore-preparation`,
    user.token,
  );
  expect(response.status).toBe(200);
  return documentVersionRestorePreparationValidationSchema.parse(
    await response.json(),
  );
};

const restoreCall = async (
  backend: Backend,
  user: User,
  documentId: string,
  versionId: string,
  token: string,
  operationId: string = crypto.randomUUID(),
): Promise<Response> =>
  await call(
    backend,
    "POST",
    `/documents/${documentId}/versions/${versionId}/restore`,
    user.token,
    { token, operationId },
  );

const restoreOk = async (
  ...parameters: Parameters<typeof restoreCall>
): Promise<z.infer<typeof documentVersionRestoreResultValidationSchema>> => {
  const response = await restoreCall(...parameters);
  expect(response.status).toBe(200);
  return documentVersionRestoreResultValidationSchema.parse(
    await response.json(),
  );
};

const restoreCode = async (response: Response): Promise<string> =>
  z.object({ code: z.string() }).parse(await response.json()).code;

// jsonb does not keep key order: compare a canonical form.
const canonical = (value: unknown): string =>
  JSON.stringify(value, (_key, item: unknown) =>
    item !== null && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(
          Object.entries(item).sort(([a], [b]) => a.localeCompare(b)),
        )
      : item,
  );

const storedContent = async (documentId: string): Promise<string> =>
  canonical((await readRow(documentId)).content);

describe("two participants, one restore, on a real backend process", () => {
  test("edits, named versions, preview, restore and a replica that may not merge", async () => {
    const backend = await startBackend();
    const owner = await signUp(backend, "Ada Owner");
    const editor = await signUp(backend, "Eve Editor");
    const documentId = await createDocument(backend, owner);
    await share(backend, owner, documentId, editor, "editor");

    // 1. Both connect and edit at once; every accepted change is acked.
    const first = await connect({ backend, documentId, user: owner });
    const second = await connect({ backend, documentId, user: editor });
    expect(first.generation).toBe(second.generation);
    const oldGeneration = first.generation;
    append(first.doc, "owner A");
    append(second.doc, "editor B");
    await waitFor(
      () =>
        [first, second].every(
          (client) =>
            textOf(client.doc).includes("owner A") &&
            textOf(client.doc).includes("editor B"),
        ) &&
        first.acks > 0 &&
        second.acks > 0,
    );
    expect(textOf(first.doc)).toBe(textOf(second.doc));

    // 2. Two named versions, by two people, the second one's content is
    // read from the live room (nothing was flushed to the row yet).
    const ownerVersionId = await nameCheckpoint(
      backend,
      owner,
      documentId,
      "Draft one",
    );
    const editorVersionId = await nameCheckpoint(
      backend,
      editor,
      documentId,
      "Editor mark",
    );

    // 3. More work after the checkpoints.
    append(first.doc, "after checkpoint");
    await waitFor(() => textOf(second.doc).includes("after checkpoint"));

    // 4. The list: kinds, authors, newest sequence first; nobody is
    // credited with a point they did not make.
    const list = await listVersions(backend, owner, documentId);
    expect(list.restoreEnabled).toBe(true);
    const sequences = list.items.map((item) => item.historySequence);
    expect(sequences).toEqual([...sequences].sort((a, b) => b - a));
    const byId = new Map(list.items.map((item) => [item.id, item]));
    expect(byId.get(ownerVersionId)).toMatchObject({
      kind: "named",
      name: "Draft one",
      checkpointCreatorId: owner.id,
    });
    expect(byId.get(editorVersionId)).toMatchObject({
      kind: "named",
      name: "Editor mark",
      checkpointCreatorId: editor.id,
    });
    const baseline = list.items.find((item) => item.kind === "baseline");
    expect(baseline?.checkpointCreatorId).toBeNull();
    expect(
      list.items.filter((item) => item.checkpointCreatorId === editor.id),
    ).toHaveLength(1);

    // 5. Preview and compare: snapshots from the editor's floor on are
    // readable by the editor too and differ by what changed between them.
    // The baseline predates the editor's membership: the floor hides it
    // from the editor's list and reads (ADR-0017), the owner sees it.
    const baselineDetail = await detail(
      backend,
      owner,
      documentId,
      baseline?.id ?? "",
    );
    expect(
      (
        await call(
          backend,
          "GET",
          `/documents/${documentId}/versions/${baseline?.id}`,
          editor.token,
        )
      ).status,
    ).toBe(404);
    expect(
      (await listVersions(backend, editor, documentId)).items.some(
        (item) => item.kind === "baseline",
      ),
    ).toBe(false);
    const draftDetail = await detail(
      backend,
      editor,
      documentId,
      ownerVersionId,
    );
    expect(JSON.stringify(baselineDetail)).not.toContain("owner A");
    expect(JSON.stringify(draftDetail)).toContain("owner A");
    expect(JSON.stringify(draftDetail)).toContain("editor B");
    expect(JSON.stringify(draftDetail)).not.toContain("after checkpoint");
    expect(JSON.stringify(draftDetail)).toContain("apples");
    expect(JSON.stringify(draftDetail)).toContain(JSON.stringify("bold"));
    const draftSnapshot = draftDetail.compatible
      ? canonical(draftDetail.content)
      : "";

    // 6. Only the owner restores.
    const editorPreparation = await call(
      backend,
      "POST",
      `/documents/${documentId}/versions/restore-preparation`,
      editor.token,
    );
    expect(editorPreparation.status).toBe(403);
    const preparation = await prepare(backend, owner, documentId);
    expect(preparation.generation).toBe(oldGeneration);
    expect(JSON.stringify(preparation.content)).toContain("after checkpoint");

    // 7. Restore; both clients are told the document was replaced.
    const result = await restoreOk(
      backend,
      owner,
      documentId,
      ownerVersionId,
      preparation.token,
    );
    expect(result.outcome).toBe("restored");
    expect(result.generation).not.toBe(oldGeneration);
    await waitFor(
      () =>
        first.closes.includes(CollaborationCloseCode.GENERATION_CHANGED) &&
        second.closes.includes(CollaborationCloseCode.GENERATION_CHANGED),
    );

    // 8. The stored document is the restored snapshot, and the old state
    // is still there as an immutable before-restore point of the owner.
    expect(await storedContent(documentId)).toBe(draftSnapshot);
    const document = documentResponseValidationSchema.parse(
      await (
        await call(backend, "GET", `/documents/${documentId}`, editor.token)
      ).json(),
    );
    expect(canonical(document.content)).toBe(draftSnapshot);
    const after = await listVersions(backend, owner, documentId);
    const safeguard = after.items.find(
      (item) => item.id === result.beforeRestoreVersionId,
    );
    expect(safeguard).toMatchObject({
      kind: "before-restore",
      checkpointCreatorId: owner.id,
      sourceGeneration: oldGeneration,
    });
    const safeguardDetail = await detail(
      backend,
      owner,
      documentId,
      result.beforeRestoreVersionId ?? "",
    );
    expect(JSON.stringify(safeguardDetail)).toContain("after checkpoint");
    // The restored version and the others are untouched.
    const unchanged = await detail(backend, owner, documentId, ownerVersionId);
    expect(unchanged).toEqual(draftDetail);
    expect(
      after.items.find((item) => item.id === editorVersionId)?.contentHash,
    ).toBe(byId.get(editorVersionId)?.contentHash ?? "");

    // 9. The replica of the editor, made before the restore, gets no
    // ticket: its Y.Doc is of another generation and is never merged.
    append(second.doc, "offline edit made on the old generation");
    const refused = await requestTicket(backend, editor, documentId, {
      protocolVersion: COLLABORATION_PROTOCOL_VERSION,
      expectedGeneration: oldGeneration,
    });
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({
      code: "generation-changed",
    });
    expect(await storedContent(documentId)).toBe(draftSnapshot);

    // 10. A fresh page of each client sees the restored document and they
    // keep editing together in the new generation.
    const reopenedOwner = await connect({
      backend,
      documentId,
      user: owner,
      expectedGeneration: result.generation,
    });
    const reopenedEditor = await connect({
      backend,
      documentId,
      user: editor,
      expectedGeneration: result.generation,
    });
    expect(reopenedOwner.generation).toBe(result.generation);
    expect(textOf(reopenedOwner.doc)).not.toContain("after checkpoint");
    expect(textOf(reopenedOwner.doc)).toContain("editor B");
    expect(textOf(reopenedOwner.doc)).toBe(textOf(reopenedEditor.doc));
    append(reopenedEditor.doc, "new work");
    await waitFor(() => textOf(reopenedOwner.doc).includes("new work"));
    await waitFor(
      async () => (await storedContent(documentId)).includes("new work"),
      15_000,
    );
    expect(await storedContent(documentId)).not.toContain(
      "offline edit made on the old generation",
    );
  }, 60_000);

  test("an automatic point arrives on the real 30 s timer, credited to nobody", async () => {
    const backend = await startBackend();
    const owner = await signUp(backend, "Ada Owner");
    const documentId = await createDocument(backend, owner);
    const client = await connect({ backend, documentId, user: owner });
    const before = await listVersions(backend, owner, documentId);
    append(client.doc, "typed once");
    // Event order: accepted change at t0, the room's write about 2 s
    // later, the point 30 s after the last accepted change.
    await waitFor(
      async () =>
        (await listVersions(backend, owner, documentId)).items.some(
          (item) => item.kind === "automatic",
        ),
      45_000,
    );
    const after = await listVersions(backend, owner, documentId);
    const automatic = after.items.find((item) => item.kind === "automatic");
    expect(automatic?.checkpointCreatorId).toBeNull();
    expect(after.items.length).toBe(before.items.length + 1);
    expect(
      JSON.stringify(
        await detail(backend, owner, documentId, automatic?.id ?? ""),
      ),
    ).toContain("typed once");
  }, 90_000);
});

describe("controlled failures at the socket", () => {
  test("a dropped network keeps the local edit and converges on reconnect; a restore meanwhile refuses the old replica", async () => {
    const backend = await startBackend();
    const owner = await signUp(backend, "Ada Owner");
    const editor = await signUp(backend, "Eve Editor");
    const documentId = await createDocument(backend, owner);
    await share(backend, owner, documentId, editor, "editor");
    const proxy = new DroppableProxy(backend.port);
    const ownerClient = await connect({ backend, documentId, user: owner });
    const editorClient = await connect({
      backend,
      documentId,
      user: editor,
      viaPort: proxy.port,
    });
    const versionId = await nameCheckpoint(backend, owner, documentId, "Start");

    // Order: e1 acked, the network is cut without a close frame, e2 is
    // typed offline, the owner types o1, the editor returns on a new
    // ticket with the same Y.Doc.
    await typeAndWaitForAck(editorClient, "e1");
    proxy.sever();
    append(editorClient.doc, "e2 offline");
    append(ownerClient.doc, "o1 meanwhile");
    await waitFor(() => textOf(ownerClient.doc).includes("o1 meanwhile"));
    const back = await connect({
      backend,
      documentId,
      doc: editorClient.doc,
      user: editor,
      expectedGeneration: editorClient.generation,
    });
    await waitFor(() =>
      ["e1", "e2 offline", "o1 meanwhile"].every(
        (text) =>
          textOf(ownerClient.doc).includes(text) &&
          textOf(back.doc).includes(text),
      ),
    );
    expect(textOf(ownerClient.doc)).toBe(textOf(back.doc));

    // Order: the network is cut again, the owner restores, the editor
    // types e3 offline and asks to come back with its old replica.
    proxy.sever();
    const preparation = await prepare(backend, owner, documentId);
    const result = await restoreOk(
      backend,
      owner,
      documentId,
      versionId,
      preparation.token,
    );
    append(back.doc, "e3 offline after restore");
    const refused = await requestTicket(backend, editor, documentId, {
      protocolVersion: COLLABORATION_PROTOCOL_VERSION,
      expectedGeneration: editorClient.generation,
    });
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({
      code: "generation-changed",
    });
    expect(result.generation).not.toBe(editorClient.generation);
    expect(await storedContent(documentId)).not.toContain("e3 offline");
    expect(await storedContent(documentId)).not.toContain("e1");
    // The work that was not in the restored version is still readable:
    // the before-restore point holds all three owner and editor edits.
    const safeguard = await detail(
      backend,
      owner,
      documentId,
      result.beforeRestoreVersionId ?? "",
    );
    for (const text of ["e1", "e2 offline", "o1 meanwhile"]) {
      expect(JSON.stringify(safeguard)).toContain(text);
    }
  }, 60_000);

  test("a message held on the wire and released after the restore reaches neither the document nor an acknowledgement", async () => {
    const backend = await startBackend();
    const owner = await signUp(backend, "Ada Owner");
    const editor = await signUp(backend, "Eve Editor");
    const documentId = await createDocument(backend, owner);
    await share(backend, owner, documentId, editor, "editor");
    const proxy = new DroppableProxy(backend.port);
    const editorClient = await connect({
      backend,
      documentId,
      user: editor,
      viaPort: proxy.port,
    });
    const versionId = await nameCheckpoint(backend, owner, documentId, "Start");
    // A change after the version, so that restoring it is a real
    // replacement and not "already current".
    await typeAndWaitForAck(editorClient, "kept until the restore");
    const acksBefore = editorClient.acks;

    // Order: the wire holds the editor's bytes, the editor types, the
    // restore commits and closes the room, the held bytes are released.
    proxy.hold();
    append(editorClient.doc, "late typing");
    const preparation = await prepare(backend, owner, documentId);
    const result = await restoreOk(
      backend,
      owner,
      documentId,
      versionId,
      preparation.token,
    );
    // The client's close reply is held too, so the release comes first:
    // the late bytes reach the server before the close handshake ends.
    proxy.release();
    await waitFor(() =>
      editorClient.closes.includes(CollaborationCloseCode.GENERATION_CHANGED),
    );
    await Bun.sleep(500);

    expect(result.outcome).toBe("restored");
    expect(editorClient.acks).toBe(acksBefore);
    expect(await storedContent(documentId)).not.toContain("late typing");
    const row = await readRow(documentId);
    expect(row.generation).toBe(result.generation);
    // Even after the document's own flush interval nothing appears.
    await Bun.sleep(2500);
    expect(await storedContent(documentId)).not.toContain("late typing");
  }, 30_000);

  test("a restore token does not survive a backend restart; a stored result does", async () => {
    const backend = await startBackend();
    const owner = await signUp(backend, "Ada Owner");
    const documentId = await createDocument(backend, owner);
    const versionId = await nameCheckpoint(backend, owner, documentId, "Start");
    const client = await connect({ backend, documentId, user: owner });
    await typeAndWaitForAck(client, "typed before the restart");

    // Order: prepared, the process stops (it writes the room), a new
    // process starts, the old token is confirmed.
    const preparation = await prepare(backend, owner, documentId);
    await backend.restart();
    const stale = await restoreCall(
      backend,
      owner,
      documentId,
      versionId,
      preparation.token,
    );
    expect(stale.status).toBe(409);
    expect(await restoreCode(stale)).toBe("restore-stale");
    expect(await storedContent(documentId)).toContain(
      "typed before the restart",
    );
    expect(
      (await readVersionRows(documentId)).filter(
        (row) => row.kind === "before-restore",
      ),
    ).toHaveLength(0);

    // A new preparation works; the same operation id, retried after a
    // second restart (the answer was lost with the process), returns the
    // stored result and changes nothing more.
    const next = await prepare(backend, owner, documentId);
    const operationId = crypto.randomUUID();
    const done = await restoreOk(
      backend,
      owner,
      documentId,
      versionId,
      next.token,
      operationId,
    );
    await backend.restart();
    const retried = await restoreOk(
      backend,
      owner,
      documentId,
      versionId,
      next.token,
      operationId,
    );
    expect(retried).toEqual(done);
    expect(
      (await readVersionRows(documentId)).filter(
        (row) => row.kind === "before-restore",
      ),
    ).toHaveLength(1);
    expect((await readRow(documentId)).generation).toBe(done.generation);
    // Same id, another version: a conflict, not a second restore.
    const other = await nameCheckpoint(backend, owner, documentId, "Another");
    const conflict = await restoreCall(
      backend,
      owner,
      documentId,
      other,
      next.token,
      operationId,
    );
    expect(conflict.status).toBe(409);
    expect(await restoreCode(conflict)).toBe("operation-conflict");
  }, 60_000);

  test("a change accepted after the preparation makes the confirmation stale and is kept", async () => {
    const backend = await startBackend();
    const owner = await signUp(backend, "Ada Owner");
    const editor = await signUp(backend, "Eve Editor");
    const documentId = await createDocument(backend, owner);
    await share(backend, owner, documentId, editor, "editor");
    const versionId = await nameCheckpoint(backend, owner, documentId, "Start");
    const ownerClient = await connect({ backend, documentId, user: owner });
    const editorClient = await connect({
      backend,
      documentId,
      user: editor,
    });
    const preparation = await prepare(backend, owner, documentId);

    // Order: the owner looks at the dialog, the editor types, the owner
    // confirms.
    await typeAndWaitForAck(editorClient, "typed while the dialog was open");
    const stale = await restoreCall(
      backend,
      owner,
      documentId,
      versionId,
      preparation.token,
    );
    expect(stale.status).toBe(409);
    expect(await restoreCode(stale)).toBe("restore-stale");
    expect(textOf(ownerClient.doc)).toContain("typed while the dialog");
    expect(ownerClient.closes).toEqual([]);
    expect(editorClient.closes).toEqual([]);
    expect(
      (await readVersionRows(documentId)).filter(
        (row) => row.kind === "before-restore",
      ),
    ).toHaveLength(0);

    // A fresh preparation sees the new text and restores it away, keeping
    // it in the before-restore point.
    const fresh = await prepare(backend, owner, documentId);
    expect(JSON.stringify(fresh.content)).toContain("typed while the dialog");
    const result = await restoreOk(
      backend,
      owner,
      documentId,
      versionId,
      fresh.token,
    );
    expect(
      JSON.stringify(
        await detail(
          backend,
          owner,
          documentId,
          result.beforeRestoreVersionId ?? "",
        ),
      ),
    ).toContain("typed while the dialog");
  }, 30_000);

  test("a ticket issued before a restore is closed with 4411 at the real upgrade, and a client without the protocol is refused", async () => {
    const backend = await startBackend();
    const owner = await signUp(backend, "Ada Owner");
    const documentId = await createDocument(backend, owner);
    const versionId = await nameCheckpoint(backend, owner, documentId, "Start");
    const live = await connect({ backend, documentId, user: owner });
    await typeAndWaitForAck(live, "changed");
    const issued = collaborationTicketResponseValidationSchema.parse(
      await (await requestTicket(backend, owner, documentId)).json(),
    );
    const preparation = await prepare(backend, owner, documentId);
    await restoreOk(backend, owner, documentId, versionId, preparation.token);

    // Order: ticket issued, restore commits, the ticket is redeemed.
    const provider = new WebsocketProvider(
      backend.wsUrl(),
      documentId,
      new Y.Doc(),
      {
        WebSocketPolyfill: OriginWebSocket,
        disableBc: true,
        params: { ticket: issued.ticket },
        shouldReconnect: () => false,
      },
    );
    providers.push(provider);
    const closes: number[] = [];
    provider.on("connection-close", (event) => {
      if (event !== null) closes.push(event.code);
    });
    await waitFor(() => closes.length > 0);
    expect(closes[0]).toBe(CollaborationCloseCode.GENERATION_CHANGED);

    // Strict mode: a page from before the protocol gets no ticket.
    const old = await requestTicket(backend, owner, documentId, {});
    expect(old.status).toBe(426);
  }, 30_000);
});

describe("rights and lifecycle on the real system", () => {
  test("the role matrix of the history routes", async () => {
    const backend = await startBackend();
    const owner = await signUp(backend, "Ada Owner");
    const editor = await signUp(backend, "Eve Editor");
    const viewer = await signUp(backend, "Vic Viewer");
    const outsider = await signUp(backend, "Olga Outsider");
    const documentId = await createDocument(backend, owner);
    await share(backend, owner, documentId, editor, "editor");
    await share(backend, owner, documentId, viewer, "viewer");
    const named = await nameCheckpoint(backend, owner, documentId, "Named");
    const base = `/documents/${documentId}/versions`;
    const status = async (
      method: "DELETE" | "GET" | "POST",
      path: string,
      user: User | undefined,
      body?: unknown,
    ): Promise<number> =>
      (await call(backend, method, path, user?.token, body)).status;

    // [role, list, read, create, preparation, delete]
    const matrix: [string, User | undefined, number[]][] = [
      ["anonymous", undefined, [401, 401, 401, 401, 401]],
      ["outsider", outsider, [404, 404, 404, 404, 404]],
      ["viewer", viewer, [200, 200, 403, 403, 403]],
      ["editor", editor, [200, 200, 201, 403, 403]],
    ];
    for (const [role, user, expected] of matrix) {
      const actual = [
        await status("GET", base, user),
        await status("GET", `${base}/${named}`, user),
        await status("POST", base, user, { name: `By ${role}` }),
        await status("POST", `${base}/restore-preparation`, user),
        await status("DELETE", `${base}/${named}`, user, { confirm: true }),
      ];
      expect({ role, actual }).toEqual({ role, actual: expected });
    }
    // The refused deletions deleted nothing; the owner may delete.
    expect((await readVersionRows(documentId)).map((r) => r.id)).toContain(
      named,
    );
    expect(
      await status("DELETE", `${base}/${named}`, owner, { confirm: true }),
    ).toBe(204);
    expect((await readVersionRows(documentId)).map((r) => r.id)).not.toContain(
      named,
    );
  }, 30_000);

  test("revoked access, archive, Trash and purge end the history without a leak", async () => {
    const backend = await startBackend();
    const owner = await signUp(backend, "Ada Owner");
    const member = await signUp(backend, "Mia Member");
    const documentId = await createDocument(backend, owner);
    await share(backend, owner, documentId, member, "editor");
    const versionId = await nameCheckpoint(backend, owner, documentId, "Kept");
    const base = `/documents/${documentId}/versions`;
    const memberClient = await connect({
      backend,
      documentId,
      user: member,
    });

    // Order: the member is removed mid-session; the socket closes and the
    // history is 404 for them, while the owner still reads it.
    expect(
      (
        await call(
          backend,
          "DELETE",
          `/documents/${documentId}/members/${member.id}`,
          owner.token,
        )
      ).status,
    ).toBe(204);
    await waitFor(() =>
      memberClient.closes.includes(CollaborationCloseCode.ACCESS_REVOKED),
    );
    expect((await call(backend, "GET", base, member.token)).status).toBe(404);
    expect(
      (await call(backend, "GET", `${base}/${versionId}`, member.token)).status,
    ).toBe(404);
    expect((await call(backend, "GET", base, owner.token)).status).toBe(200);

    // Archive: the owner still reads, restore and checkpoints need an
    // active document (409).
    expect(
      (
        await call(backend, "POST", "/documents/archive", owner.token, {
          ids: [documentId],
        })
      ).status,
    ).toBe(204);
    expect((await call(backend, "GET", base, owner.token)).status).toBe(200);
    expect(
      (await call(backend, "POST", base, owner.token, { name: "Late" })).status,
    ).toBe(409);
    const archivedPreparation = await call(
      backend,
      "POST",
      `${base}/restore-preparation`,
      owner.token,
    );
    expect(archivedPreparation.status).toBe(409);
    expect(await restoreCode(archivedPreparation)).toBe("document-inactive");
    await call(backend, "POST", "/documents/unarchive", owner.token, {
      ids: [documentId],
    });

    // Trash: everything is 404 for the owner too; the rows stay.
    await call(backend, "POST", "/documents/trash", owner.token, {
      ids: [documentId],
    });
    expect((await call(backend, "GET", base, owner.token)).status).toBe(404);
    expect(
      (await call(backend, "POST", `${base}/restore-preparation`, owner.token))
        .status,
    ).toBe(404);
    expect((await readVersionRows(documentId)).length).toBeGreaterThan(0);

    // Purge: the versions go with the document.
    expect(
      (
        await call(backend, "POST", "/documents/purge", owner.token, {
          ids: [documentId],
        })
      ).status,
    ).toBe(204);
    expect(await readVersionRows(documentId)).toHaveLength(0);
  }, 30_000);

  test("a version of an unsupported schema is listed but neither shown nor restored", async () => {
    const backend = await startBackend();
    const owner = await signUp(backend, "Ada Owner");
    const documentId = await createDocument(backend, owner);
    const versionId = await nameCheckpoint(
      backend,
      owner,
      documentId,
      "From the future",
    );
    await database.client
      .update(documentVersionModel)
      .set({ schemaVersion: "from-the-future" })
      .where(eq(documentVersionModel.id, versionId));
    const client = await connect({ backend, documentId, user: owner });
    await typeAndWaitForAck(client, "current work");

    const list = await listVersions(backend, owner, documentId);
    expect(list.items.some((item) => item.id === versionId)).toBe(true);
    const shown = await detail(backend, owner, documentId, versionId);
    expect(shown).toMatchObject({
      compatible: false,
      reason: "unsupported-schema",
    });
    expect(shown).not.toHaveProperty("content");
    const preparation = await prepare(backend, owner, documentId);
    const refused = await restoreCall(
      backend,
      owner,
      documentId,
      versionId,
      preparation.token,
    );
    expect(refused.status).toBe(422);
    expect(await restoreCode(refused)).toBe("version-incompatible");
    // Nothing changed: the room goes on and the text is still there.
    expect(client.closes).toEqual([]);
    expect(textOf(client.doc)).toContain("current work");
    expect(
      (await readVersionRows(documentId)).filter(
        (row) => row.kind === "before-restore",
      ),
    ).toHaveLength(0);
  }, 30_000);
});
