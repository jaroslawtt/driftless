import { mkdtemp, readdir, rm, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  AttachmentLimit,
  type AttachmentDto,
  attachmentErrorValidationSchema,
  attachmentValidationSchema,
  COLLABORATION_FRAGMENT_NAME,
  COLLABORATION_PROTOCOL_VERSION,
  collaborationTicketResponseValidationSchema,
  CollaborationYjsMessageType,
  documentContentToYXmlFragment,
  documentListResponseValidationSchema,
  documentResponseValidationSchema,
  documentVersionDetailValidationSchema,
  documentVersionRestorePreparationValidationSchema,
  encodeCollaborationState,
  getDocumentAttachmentIds,
  getDocumentSchemaVersion,
} from "@shared/index";
import { type Socket, type TCPSocketListener } from "bun";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  test,
} from "bun:test";
import { eq, inArray } from "drizzle-orm";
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

// Ticket attachments/07: attachments on the real system (ADR-0022). Every
// test talks HTTP and websocket to a separate backend process (`bun run
// src/index.ts`, strict history mode on for that process only, so restore
// works; driftless_test; an ATTACHMENTS_DIR of its own) with y-websocket
// clients, so the room, the Trash, purge, restore and the sweeper's run at
// start are the real ones. A TCP relay cuts an upload without a close. Users
// are throwaway and only their rows are deleted (documents, versions and
// attachment rows cascade); the files live in the run's own directory,
// removed at the end.
//
// A starting backend sweeps every attachment row of driftless_test older
// than seven days, whoever's it is, and this file seeds such rows itself, so
// the whole file runs under the advisory lock 5005004 (the attachment sweeper
// tests' key). The lock is taken before any backend starts.

const BACKEND_DIRECTORY = `${import.meta.dir}/../../..`;
const ORIGIN = config.collaboration.frontendOrigin;
const WAIT = 8000;
const DAY = 86_400_000;
const SWEEPER_TESTS_LOCK_KEY = 5_005_004;

const lockConnection = postgres(config.database.url, {
  max: 1,
  onnotice: () => {},
});

const userIds: string[] = [];
const providers: WebsocketProvider[] = [];
const backends: Backend[] = [];
const proxies: DroppableProxy[] = [];
const directories: string[] = [];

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

const newDirectory = async (): Promise<string> => {
  const directory = await mkdtemp(join(tmpdir(), "driftless-attachments-"));

  directories.push(directory);

  return directory;
};

class Backend {
  public readonly port = freePort();

  private logs: Promise<string> = Promise.resolve("");

  private process: ReturnType<typeof Bun.spawn> | null = null;

  public constructor(public readonly directory: string) {}

  public get base(): string {
    return `http://127.0.0.1:${this.port}`;
  }

  public async start(): Promise<void> {
    const process = Bun.spawn(["bun", "run", "src/index.ts"], {
      cwd: BACKEND_DIRECTORY,
      env: {
        ...Bun.env,
        ATTACHMENTS_DIR: this.directory,
        DATABASE_URL: Bun.env["TEST_DATABASE_URL"] ?? "",
        FRONTEND_ORIGIN: ORIGIN,
        HISTORY_RESTORE_ENABLED: "true",
        PORT: String(this.port),
      },
      stderr: "pipe",
      stdout: "pipe",
    });

    this.process = process;
    // Read from the first byte, so a full pipe never stops the backend.
    this.logs = Promise.all([
      new Response(process.stdout).text(),
      new Response(process.stderr).text(),
    ]).then(([out, err]) => `${out}\n${err}`);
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
  public async stop(): Promise<string> {
    const running = this.process;

    this.process = null;

    if (running === null) return await this.logs;

    running.kill("SIGTERM");
    await running.exited;

    return await this.logs;
  }

  public wsUrl(port = this.port): string {
    return `ws://127.0.0.1:${port}/collaboration/yjs`;
  }
}

beforeAll(async () => {
  await lockConnection`SELECT pg_advisory_lock(${SWEEPER_TESTS_LOCK_KEY})`;
}, LOCK_WAIT_TIMEOUT_MS);

afterEach(async () => {
  for (const provider of providers.splice(0)) provider.destroy();

  for (const proxy of proxies.splice(0)) proxy.stop();

  for (const backend of backends.splice(0)) await backend.stop();

  const ids = userIds.splice(0);

  if (ids.length > 0) {
    await deleteTestUsers(ids);
  }
});

afterAll(async () => {
  try {
    for (const backend of backends.splice(0)) await backend.stop();

    for (const directory of directories.splice(0)) {
      await rm(directory, { force: true, recursive: true });
    }
  } finally {
    await lockConnection`SELECT pg_advisory_unlock(${SWEEPER_TESTS_LOCK_KEY})`;
    await lockConnection.end();
  }
});

const startBackend = async (directory?: string): Promise<Backend> => {
  const backend = new Backend(directory ?? (await newDirectory()));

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
    email: `attachments-process-${crypto.randomUUID()}@example.com`,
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

const fragmentOf = (doc: Y.Doc): Y.XmlFragment =>
  doc.getXmlFragment(COLLABORATION_FRAGMENT_NAME);

const createDocument = async (
  backend: Backend,
  owner: User,
): Promise<string> => {
  const doc = new Y.Doc();

  documentContentToYXmlFragment(
    {
      type: "doc",
      content: [
        {
          type: "heading",
          attrs: { level: 1 },
          content: [{ type: "text", text: "Attachments" }],
        },
        { type: "paragraph", content: [{ type: "text", text: "Body" }] },
      ],
    },
    fragmentOf(doc),
  );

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

type Team = {
  backend: Backend;
  documentId: string;
  editor: User;
  owner: User;
  viewer: User;
};

const makeTeam = async (directory?: string): Promise<Team> => {
  const backend = await startBackend(directory);
  const [owner, editor, viewer] = await Promise.all([
    signUp(backend, "Ada Owner"),
    signUp(backend, "Eve Editor"),
    signUp(backend, "Vic Viewer"),
  ]);
  const documentId = await createDocument(backend, owner);

  await share(backend, owner, documentId, editor, "editor");
  await share(backend, owner, documentId, viewer, "viewer");

  return { backend, documentId, editor, owner, viewer };
};

const text = (value: string): number[] =>
  [...value].map((character) => character.charCodeAt(0));

const png = (width = 4, height = 3, size = 64): Uint8Array => {
  const bytes = new Uint8Array(Math.max(size, 33));
  const view = new DataView(bytes.buffer);

  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  view.setUint32(8, 13);
  bytes.set(text("IHDR"), 12);
  view.setUint32(16, width);
  view.setUint32(20, height);

  return bytes;
};

const upload = async (
  backend: Backend,
  user: User,
  documentId: string,
  body: Uint8Array | string,
  name = "file.bin",
  type = "application/octet-stream",
): Promise<Response> =>
  await fetch(`${backend.base}/documents/${documentId}/attachments`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${user.token}`,
      "content-type": type,
      "x-attachment-name": encodeURIComponent(name),
    },
    body: typeof body === "string" ? body : new Uint8Array(body),
  });

const uploaded = async (
  backend: Backend,
  user: User,
  documentId: string,
  body: Uint8Array | string,
  name = "file.bin",
  type = "application/octet-stream",
): Promise<AttachmentDto> => {
  const response = await upload(backend, user, documentId, body, name, type);

  expect(response.status).toBe(201);

  return attachmentValidationSchema.parse(await response.json());
};

const download = async (
  backend: Backend,
  user: User,
  documentId: string,
  attachmentId: string,
): Promise<Response> =>
  await call(
    backend,
    "GET",
    `/documents/${documentId}/attachments/${attachmentId}`,
    user.token,
  );

const errorCode = async (response: Response): Promise<string> =>
  attachmentErrorValidationSchema.parse(await response.json()).code;

const rowsOf = async (documentId: string) =>
  await database.client
    .select()
    .from(documentAttachmentModel)
    .where(eq(documentAttachmentModel.documentId, documentId));

const rowOf = async (attachmentId: string) =>
  (
    await database.client
      .select()
      .from(documentAttachmentModel)
      .where(eq(documentAttachmentModel.id, attachmentId))
  )[0];

// `<dir>/ab/cd/<key>`: the layout is the storage's own (ADR-0022).
const fileOf = (directory: string, key: string): string =>
  join(directory, key.slice(0, 2), key.slice(2, 4), key);

const hasFile = async (directory: string, key: string): Promise<boolean> =>
  await Bun.file(fileOf(directory, key)).exists();

const temporaryFiles = async (directory: string): Promise<string[]> =>
  await readdir(join(directory, "tmp")).catch(() => []);

const documentRow = async (documentId: string) => {
  const [row] = await database.client
    .select()
    .from(documentModel)
    .where(eq(documentModel.id, documentId));

  return row;
};

const contentIds = async (documentId: string): Promise<string[]> =>
  getDocumentAttachmentIds((await documentRow(documentId))?.content);

type Client = { closes: number[]; doc: Y.Doc; provider: WebsocketProvider };

const connect = async ({
  backend,
  documentId,
  user,
}: {
  backend: Backend;
  documentId: string;
  user: User;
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
  const provider = new WebsocketProvider(backend.wsUrl(), documentId, doc, {
    WebSocketPolyfill: OriginWebSocket,
    disableBc: true,
    params: { ticket: ticket.ticket },
    shouldReconnect: () => false,
  });
  const client: Client = { closes: [], doc, provider };
  const ignore = (
    _encoder: unknown,
    decoder: Parameters<typeof decoding.readVarUint8Array>[0],
  ): void => {
    decoding.readVarUint8Array(decoder);
  };

  provider.messageHandlers[CollaborationYjsMessageType.ACK] = ignore as never;
  provider.on("connection-close", (event) => {
    if (event !== null) client.closes.push(event.code);
  });
  providers.push(provider);
  await waitFor(() => provider.synced);

  return client;
};

const nodeOf = (attachment: AttachmentDto): Y.XmlElement => {
  const element = new Y.XmlElement(attachment.kind);

  element.setAttribute("attachmentId", attachment.id);

  if (attachment.kind === "image") {
    element.setAttribute("alt", "");
  } else {
    element.setAttribute("name", attachment.name);
    element.setAttribute("size", attachment.size as never);
  }

  return element;
};

const insertNode = (client: Client, attachment: AttachmentDto): void => {
  client.doc.transact(() => {
    const fragment = fragmentOf(client.doc);

    fragment.insert(fragment.length, [nodeOf(attachment)]);
  });
};

const removeNode = (client: Client, attachmentId: string): void => {
  client.doc.transact(() => {
    const fragment = fragmentOf(client.doc);

    fragment.forEach((child, index) => {
      if (
        child instanceof Y.XmlElement &&
        child.getAttribute("attachmentId") === attachmentId
      ) {
        fragment.delete(index, 1);
      }
    });
  });
};

const hasNode = (client: Client, attachmentId: string): boolean =>
  fragmentOf(client.doc)
    .toArray()
    .some(
      (child) =>
        child instanceof Y.XmlElement &&
        child.getAttribute("attachmentId") === attachmentId,
    );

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

const lifecycle = async (
  backend: Backend,
  owner: User,
  documentId: string,
  action: "purge" | "restore" | "trash",
): Promise<void> => {
  const response = await call(
    backend,
    "POST",
    `/documents/${action}`,
    owner.token,
    { ids: [documentId] },
  );

  expect(response.status).toBe(action === "trash" ? 200 : 204);
};

type Pair = {
  client?: Socket<Pair>;
  pending: Uint8Array[];
  upstream?: Socket<Pair>;
};

// A TCP relay between a client and the backend that can cut every
// connection without a close (a dropped network).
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

describe("roles and the node reaching everyone", () => {
  test("owner and editor upload and download, a viewer downloads and cannot upload, the node reaches all", async () => {
    const { backend, documentId, editor, owner, viewer } = await makeTeam();
    const picture = await uploaded(
      backend,
      owner,
      documentId,
      png(),
      "chart.png",
      "image/png",
    );
    const report = await uploaded(
      backend,
      editor,
      documentId,
      "%PDF-1.4 report",
      "report.pdf",
    );

    expect(picture.kind).toBe("image");
    expect(report.kind).toBe("file");

    const denied = await upload(backend, viewer, documentId, "x");

    expect(denied.status).toBe(403);
    expect(await rowsOf(documentId)).toHaveLength(2);

    for (const user of [owner, editor, viewer]) {
      for (const attachment of [picture, report]) {
        const response = await download(
          backend,
          user,
          documentId,
          attachment.id,
        );

        expect(response.status).toBe(200);
        expect(new Uint8Array(await response.arrayBuffer()).byteLength).toBe(
          attachment.size,
        );
      }
    }

    const row = await rowOf(picture.id);

    expect(row).toBeDefined();
    expect(await hasFile(backend.directory, row?.storageKey ?? "")).toBe(true);

    const [ownerClient, editorClient, viewerClient] = await Promise.all(
      [owner, editor, viewer].map(
        async (user) => await connect({ backend, documentId, user }),
      ),
    );

    // The node goes in only now that the file is stored, and every client
    // gets it with no reload.
    insertNode(ownerClient as Client, picture);
    insertNode(editorClient as Client, report);

    await waitFor(() =>
      [ownerClient, editorClient, viewerClient].every(
        (client) =>
          client !== undefined &&
          hasNode(client, picture.id) &&
          hasNode(client, report.id),
      ),
    );
    await waitFor(async () => {
      const ids = await contentIds(documentId);

      return ids.includes(picture.id) && ids.includes(report.id);
    });
  });
});

describe("what is served", () => {
  test("SVG, HTML and PDF are downloads only, a PNG named .svg is a PNG inline", async () => {
    const { backend, documentId, owner } = await makeTeam();
    const cases = [
      [
        "image.svg",
        "image/svg+xml",
        "<svg xmlns='http://www.w3.org/2000/svg'/>",
      ],
      ["page.html", "text/html", "<script>alert(1)</script>"],
      ["doc.pdf", "application/pdf", "%PDF-1.7 body"],
    ] as const;

    for (const [name, type, body] of cases) {
      const attachment = await uploaded(
        backend,
        owner,
        documentId,
        body,
        name,
        type,
      );
      const response = await download(
        backend,
        owner,
        documentId,
        attachment.id,
      );

      expect(attachment.kind).toBe("file");
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toBe(
        "application/octet-stream",
      );
      expect(response.headers.get("content-disposition")).toStartWith(
        "attachment",
      );
      expect(response.headers.get("x-content-type-options")).toBe("nosniff");
      expect(response.headers.get("content-security-policy")).toContain(
        "sandbox",
      );
    }

    const disguised = await uploaded(
      backend,
      owner,
      documentId,
      png(),
      "x.svg",
      "image/svg+xml",
    );
    const response = await download(backend, owner, documentId, disguised.id);

    expect(disguised.kind).toBe("image");
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(response.headers.get("content-disposition")).toStartWith("inline");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  });

  test("a name with ../ never reaches the disk path", async () => {
    const { backend, documentId, owner } = await makeTeam();
    const attachment = await uploaded(
      backend,
      owner,
      documentId,
      "plain text",
      "../../escape.txt",
    );

    // Separators become "_": the name is a label, never a path.
    expect(attachment.name).toBe("_.._escape.txt");

    const row = await rowOf(attachment.id);

    expect(await hasFile(backend.directory, row?.storageKey ?? "")).toBe(true);
    expect(
      await Bun.file(join(backend.directory, "../escape.txt")).exists(),
    ).toBe(false);
    expect(
      (await readdir(backend.directory)).every((entry) =>
        /^(?:[0-9a-f]{2}|tmp)$/u.test(entry),
      ),
    ).toBe(true);
  });
});

describe("access follows the document", () => {
  test("Trash is 404 for everyone, Restore brings the file back, a removed member is 404", async () => {
    const { backend, documentId, editor, owner } = await makeTeam();
    const attachment = await uploaded(backend, owner, documentId, "bytes");

    await lifecycle(backend, owner, documentId, "trash");

    for (const user of [owner, editor]) {
      const response = await download(backend, user, documentId, attachment.id);

      expect(response.status).toBe(404);
    }

    await lifecycle(backend, owner, documentId, "restore");

    expect(
      (await download(backend, editor, documentId, attachment.id)).status,
    ).toBe(200);

    const removed = await call(
      backend,
      "DELETE",
      `/documents/${documentId}/members/${editor.id}`,
      owner.token,
    );

    expect(removed.status).toBe(204);
    expect(
      (await download(backend, editor, documentId, attachment.id)).status,
    ).toBe(404);
    expect(
      (await download(backend, owner, documentId, attachment.id)).status,
    ).toBe(200);
  });

  test("purge deletes the row and the file from the disk", async () => {
    const { backend, documentId, owner } = await makeTeam();
    const attachment = await uploaded(backend, owner, documentId, "bytes");
    const key = (await rowOf(attachment.id))?.storageKey ?? "";

    expect(await hasFile(backend.directory, key)).toBe(true);

    await lifecycle(backend, owner, documentId, "trash");
    await lifecycle(backend, owner, documentId, "purge");

    await waitFor(async () => !(await hasFile(backend.directory, key)));

    expect(await rowOf(attachment.id)).toBeUndefined();
  });
});

describe("history and the sweeper", () => {
  test("a version keeps the node, restoring it over a deleted file gives 404 and breaks nothing", async () => {
    const { backend, documentId, owner } = await makeTeam();
    const picture = await uploaded(
      backend,
      owner,
      documentId,
      png(),
      "chart.png",
      "image/png",
    );
    const client = await connect({ backend, documentId, user: owner });

    insertNode(client, picture);

    const versionId = await checkpoint(backend, owner, documentId, "Chart in");
    const detail = await call(
      backend,
      "GET",
      `/documents/${documentId}/versions/${versionId}`,
      owner.token,
    );
    const body = documentVersionDetailValidationSchema.parse(
      await detail.json(),
    );

    expect(JSON.stringify(body)).toContain(picture.id);

    const deleted = await call(
      backend,
      "DELETE",
      `/documents/${documentId}/attachments/${picture.id}`,
      owner.token,
    );

    expect(deleted.status).toBe(204);
    expect(
      (await download(backend, owner, documentId, picture.id)).status,
    ).toBe(404);

    await restoreTo(backend, owner, documentId, versionId);

    const current = await call(
      backend,
      "GET",
      `/documents/${documentId}`,
      owner.token,
    );

    expect(current.status).toBe(200);
    expect(JSON.stringify(await current.json())).toContain(picture.id);
    expect(
      (await download(backend, owner, documentId, picture.id)).status,
    ).toBe(404);
    expect(
      (
        await call(
          backend,
          "GET",
          `/documents/${documentId}/versions`,
          owner.token,
        )
      ).status,
    ).toBe(200);
  });

  test("a starting backend sweeps what nothing names and keeps a file only a version names", async () => {
    const { backend, documentId, owner } = await makeTeam();
    const kept = await uploaded(
      backend,
      owner,
      documentId,
      png(),
      "kept.png",
      "image/png",
    );
    const lost = await uploaded(backend, owner, documentId, "lost bytes");
    const client = await connect({ backend, documentId, user: owner });

    insertNode(client, kept);
    await checkpoint(backend, owner, documentId, "Keeps the picture");
    removeNode(client, kept.id);
    await waitFor(
      async () => !(await contentIds(documentId)).includes(kept.id),
    );

    const keptRow = await rowOf(kept.id);
    const lostRow = await rowOf(lost.id);
    const orphanKey = crypto.randomUUID();
    const strayKey = crypto.randomUUID();
    const old = new Date(Date.now() - 8 * DAY);
    const stale = new Date(Date.now() - 2 * DAY);

    // Rows older than seven days, a file with no row and a leftover
    // temporary file older than a day.
    await database.client
      .update(documentAttachmentModel)
      .set({ createdAt: old })
      .where(inArray(documentAttachmentModel.id, [kept.id, lost.id]));
    await Bun.write(fileOf(backend.directory, orphanKey), "orphan");
    await Bun.write(join(backend.directory, "tmp", strayKey), "stray");
    await utimes(fileOf(backend.directory, orphanKey), stale, stale);
    await utimes(join(backend.directory, "tmp", strayKey), stale, stale);
    await backend.stop();

    // The new process sweeps at once, over the same directory.
    const second = await startBackend(backend.directory);

    await waitFor(async () => (await rowOf(lost.id)) === undefined, 15_000);
    await waitFor(
      async () =>
        !(await hasFile(second.directory, orphanKey)) &&
        !(await Bun.file(join(second.directory, "tmp", strayKey)).exists()),
      15_000,
    );

    expect(await rowOf(kept.id)).toBeDefined();
    expect(await hasFile(second.directory, keptRow?.storageKey ?? "")).toBe(
      true,
    );
    expect(await hasFile(second.directory, lostRow?.storageKey ?? "")).toBe(
      false,
    );
  });

  test("a backend over a directory that does not exist yet logs no sweep failure", async () => {
    const directory = join(await newDirectory(), "not-created-yet");
    const backend = await startBackend(directory);

    // The first sweep runs at start; a success logs nothing.
    await Bun.sleep(2000);

    const logs = await backend.stop();

    expect(logs).not.toContain("failed");
    expect(logs).not.toContain("Listing");
  });
});

describe("limits", () => {
  const seed = (documentId: string, uploaderId: string, sizeBytes: number) =>
    ({
      documentId,
      uploaderId,
      name: "seed",
      contentType: "application/octet-stream",
      kind: "file",
      sizeBytes,
      sha256: "0".repeat(64),
      storageKey: crypto.randomUUID(),
    }) as const;

  test("file, picture, document and owner limits answer with their codes and write nothing", async () => {
    const { backend, documentId, owner } = await makeTeam();

    const fileTooLarge = await upload(
      backend,
      owner,
      documentId,
      new Uint8Array(AttachmentLimit.FILE_MAX_BYTES + 1),
    );

    expect(fileTooLarge.status).toBe(413);
    expect(await errorCode(fileTooLarge)).toBe("file-too-large");

    const imageTooLarge = await upload(
      backend,
      owner,
      documentId,
      png(10, 10, AttachmentLimit.IMAGE_MAX_BYTES + 1),
      "big.png",
      "image/png",
    );

    expect(imageTooLarge.status).toBe(413);
    expect(await errorCode(imageTooLarge)).toBe("image-too-large");

    await database.client
      .insert(documentAttachmentModel)
      .values(
        Array.from({ length: AttachmentLimit.PER_DOCUMENT_COUNT }, () =>
          seed(documentId, owner.id, 1),
        ),
      );

    const full = await upload(backend, owner, documentId, "x");

    expect(full.status).toBe(409);
    expect(await errorCode(full)).toBe("document-limit");

    await database.client
      .delete(documentAttachmentModel)
      .where(eq(documentAttachmentModel.documentId, documentId));
    await database.client
      .insert(documentAttachmentModel)
      .values(seed(documentId, owner.id, AttachmentLimit.PER_DOCUMENT_BYTES));

    const heavy = await upload(backend, owner, documentId, "x");

    expect(heavy.status).toBe(409);
    expect(await errorCode(heavy)).toBe("document-limit");

    const other = await createDocument(backend, owner);

    await database.client
      .update(documentAttachmentModel)
      .set({ sizeBytes: AttachmentLimit.PER_OWNER_BYTES })
      .where(eq(documentAttachmentModel.documentId, documentId));

    const quota = await upload(backend, owner, other, "x");

    expect(quota.status).toBe(409);
    expect(await errorCode(quota)).toBe("owner-quota");
    expect(await rowsOf(other)).toHaveLength(0);
    expect(await temporaryFiles(backend.directory)).toHaveLength(0);
  });
});

describe("a cut upload", () => {
  test("leaves no row and no temporary file", async () => {
    const { backend, documentId, owner } = await makeTeam();
    const relay = new DroppableProxy(backend.port);
    const socket = await Bun.connect({
      hostname: "127.0.0.1",
      port: relay.port,
      socket: { data: () => {}, error: () => {} },
    });
    const head = [
      `POST /documents/${documentId}/attachments HTTP/1.1`,
      `Host: 127.0.0.1:${backend.port}`,
      `Authorization: Bearer ${owner.token}`,
      "Content-Type: application/octet-stream",
      "X-Attachment-Name: cut.bin",
      "Content-Length: 2000000",
      "",
      "",
    ].join("\r\n");

    socket.write(head);
    socket.write(new Uint8Array(100_000).fill(97));
    socket.flush();

    // The body is on its way to a temporary file; then the network drops.
    await waitFor(
      async () => (await temporaryFiles(backend.directory)).length > 0,
    );
    relay.sever();
    socket.end();

    await waitFor(
      async () => (await temporaryFiles(backend.directory)).length === 0,
    );

    expect(await rowsOf(documentId)).toHaveLength(0);
  });
});

describe("names and bodies stay out of everything else", () => {
  test("not in the search text, the excerpt, the search or the logs", async () => {
    const { backend, documentId, owner, viewer } = await makeTeam();
    const nameWord = uniqueWord();
    const bodyWord = uniqueWord();
    const attachment = await uploaded(
      backend,
      owner,
      documentId,
      `report ${bodyWord}`,
      `${nameWord}.txt`,
    );
    const client = await connect({ backend, documentId, user: owner });

    insertNode(client, attachment);
    await waitFor(async () =>
      (await contentIds(documentId)).includes(attachment.id),
    );

    // Refusals carry names too.
    await upload(backend, viewer, documentId, bodyWord, `${nameWord}.bin`);
    await upload(
      backend,
      owner,
      documentId,
      new Uint8Array(AttachmentLimit.FILE_MAX_BYTES + 1),
      `${nameWord}.big`,
    );

    const row = await documentRow(documentId);

    for (const word of [nameWord, bodyWord]) {
      expect(row?.searchText ?? "").not.toContain(word);
      expect(row?.excerpt ?? "").not.toContain(word);

      const search = await call(
        backend,
        "GET",
        `/documents?${new URLSearchParams({ q: word }).toString()}`,
        owner.token,
      );

      expect(
        documentListResponseValidationSchema.parse(await search.json()).total,
      ).toBe(0);
    }

    const logs = await backend.stop();

    expect(logs).not.toContain(nameWord);
    expect(logs).not.toContain(bodyWord);
  });
});
