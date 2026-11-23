import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { connect as connectSocket, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  AuthForwardedHeader,
  COLLABORATION_FRAGMENT_NAME,
  COLLABORATION_PROTOCOL_VERSION,
  collaborationTicketResponseValidationSchema,
  CollaborationYjsMessageType,
  documentContentToYXmlFragment,
  documentContentValidationSchema,
  documentResponseValidationSchema,
  encodeCollaborationState,
  ExportLimit,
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
import { strFromU8, unzipSync } from "fflate";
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

// Ticket export-import/09: the export routes of ADR-0025 on the real system.
// Every test talks HTTP, and where a room matters websocket, to a separate
// backend process (`bun run src/index.ts` on driftless_test, an
// ATTACHMENTS_DIR of its own). The Sec-Fetch-Site rule belongs to the Next
// route handler, which this process does not run: the e2e run holds it. The
// 503 `export-unavailable` of Bun older than 1.4.0 has no switch in the
// process (`bunVersion` is the service's constructor option), so
// `document-export-set.test.ts` keeps it.
//
// A stream that must stay open is a raw `node:net` client that reads the
// first bytes and pauses, so the backend's async-pull body stops on
// backpressure; ending the socket is the client dropping.

const BACKEND_DIRECTORY = `${import.meta.dir}/../../..`;
const ORIGIN = config.collaboration.frontendOrigin;
const PASSWORD = "lovelace1";
const WAIT = 10_000;
const TEST_TIMEOUT = 60_000;
// A starting backend sweeps and purges over every row of the shared
// driftless_test; tests elsewhere seed rows those act on under these
// session-level advisory locks, so the backend starts while all three are
// held (the order of the sweeper tests) and they are let go when it first
// answers. This file seeds no such rows.
const START_LOCK_KEYS = [5_005_004, 5_005_003, 5_005_002];
// Big enough that a paused client stops the stream on backpressure.
const BIG_FILE_BYTES = 24 * 1024 * 1024;

const userIds: string[] = [];
const providers: WebsocketProvider[] = [];
const sockets: Socket[] = [];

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
    this.directory = await mkdtemp(join(tmpdir(), "export-import-process-"));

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

// ----- the backend's API -----

type User = { email: string; id: string; token: string };

const call = async (
  method: "DELETE" | "GET" | "POST" | "PUT",
  path: string,
  token?: string,
  body?: unknown,
): Promise<Response> =>
  await fetch(`${backend.base}${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      [AuthForwardedHeader.CLIENT_ADDRESS]: crypto.randomUUID(),
      ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

const signUp = async (label: string): Promise<User> => {
  const email = `export-import-process-${label}-${crypto.randomUUID()}@example.com`;
  const response = await call("POST", "/auth/sign-up", undefined, {
    fullName: `${label} Exporter`,
    email,
    password: PASSWORD,
    hasAcceptedTerms: true,
  });

  expect(response.status).toBe(200);

  const body = z
    .object({
      user: z.object({ id: z.guid() }),
      session: z.object({ token: z.string() }),
    })
    .parse(await response.json());

  userIds.push(body.user.id);

  return { email, id: body.user.id, token: body.session.token };
};

// A word no other row of the shared database holds.
const uniqueWord = (): string => `zq${crypto.randomUUID().replaceAll("-", "")}`;

type Made = { id: string; text: string; title: string };

const createDocument = async (owner: User): Promise<Made> => {
  const title = uniqueWord();
  const text = uniqueWord();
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
          { type: "paragraph", content: [{ type: "text", text }] },
        ],
      }),
    ),
    doc.getXmlFragment(COLLABORATION_FRAGMENT_NAME),
  );

  const response = await call("POST", "/documents", owner.token, {
    state: encodeCollaborationState(Y.encodeStateAsUpdate(doc)),
  });

  expect(response.status).toBe(201);

  return {
    id: documentResponseValidationSchema.parse(await response.json()).id,
    text,
    title,
  };
};

const shareDocument = async (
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

const post = async (
  user: User,
  path: string,
  body: unknown,
  expected = 204,
): Promise<void> => {
  const response = await call("POST", path, user.token, body);

  expect(response.status).toBe(expected);
};

const createSpace = async (
  owner: User,
): Promise<{ id: string; name: string }> => {
  const name = `sp${crypto.randomUUID().slice(0, 8)}`;
  const response = await call("POST", "/spaces", owner.token, { name });

  expect(response.status).toBe(201);

  return {
    id: z.object({ id: z.guid() }).parse(await response.json()).id,
    name,
  };
};

const joinSpace = async (
  owner: User,
  spaceId: string,
  member: User,
): Promise<void> => {
  const link = await call("PUT", `/spaces/${spaceId}/share-link`, owner.token, {
    role: "viewer",
  });

  expect(link.status).toBe(200);

  const { token } = z.object({ token: z.string() }).parse(await link.json());

  expect(
    (await call("POST", `/space-links/${token}/join`, member.token)).status,
  ).toBe(200);
};

const upload = async (
  user: User,
  documentId: string,
  body: Uint8Array,
  name: string,
): Promise<{ id: string; kind: string; size: number }> => {
  const response = await fetch(
    `${backend.base}/documents/${documentId}/attachments`,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${user.token}`,
        "content-type": "application/octet-stream",
        "x-attachment-name": encodeURIComponent(name),
      },
      body,
    },
  );

  expect(response.status).toBe(201);

  return z
    .object({ id: z.guid(), kind: z.string(), size: z.number() })
    .parse(await response.json());
};

// ----- rooms -----

const ticketUrl = async (
  documentId: string,
  token: string,
): Promise<string> => {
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

  return collaborationTicketResponseValidationSchema.parse(
    await response.json(),
  ).ticket;
};

const openRoom = async (
  documentId: string,
  token: string,
): Promise<WebsocketProvider> => {
  const ticket = await ticketUrl(documentId, token);
  const provider = new WebsocketProvider(
    backend.wsUrl(),
    documentId,
    new Y.Doc(),
    {
      WebSocketPolyfill: OriginWebSocket,
      disableBc: true,
      params: { ticket },
      shouldReconnect: () => false,
    },
  );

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
  providers.push(provider);
  await waitFor(() => provider.synced);

  return provider;
};

const fragmentOf = (provider: WebsocketProvider): Y.XmlFragment =>
  provider.doc.getXmlFragment(COLLABORATION_FRAGMENT_NAME);

// Adds `file` blocks naming uploaded attachments, through a room, and waits
// until the closing room has written them.
const addFileNodes = async (
  owner: User,
  documentId: string,
  files: { id: string; name: string; size: number }[],
): Promise<void> => {
  const provider = await openRoom(documentId, owner.token);

  provider.doc.transact(() => {
    for (const file of files) {
      const node = new Y.XmlElement("file");

      node.setAttribute("attachmentId", file.id);
      node.setAttribute("name", file.name);
      node.setAttribute("size", file.size as never);
      fragmentOf(provider).insert(fragmentOf(provider).length, [node]);
    }
  });
  await Bun.sleep(300);
  provider.destroy();
  await waitFor(async () => {
    const [row] = await database.client
      .select({ content: documentModel.content })
      .from(documentModel)
      .where(eq(documentModel.id, documentId));
    const text = JSON.stringify(row?.content);

    return files.every((file) => text.includes(file.id));
  });
};

// ----- exports -----

const singleUrl = (id: string, format: string, preflight = false): string =>
  `/documents/${id}/export?format=${format}${preflight ? "&preflight=1" : ""}`;

const setUrl = (
  query: Record<string, string>,
  format = "markdown",
  preflight = false,
): string => {
  const parameters = new URLSearchParams({ format, ...query });

  if (preflight) parameters.set("preflight", "1");

  return `/documents/export?${parameters.toString()}`;
};

const selectionUrl = (ids: string[], preflight = false): string =>
  setUrl({ scope: "selection", ids: ids.join(",") }, "markdown", preflight);

const get = async (user: User, path: string): Promise<Response> =>
  await call("GET", path, user.token);

const codeOf = async (response: Response): Promise<string | undefined> =>
  z.object({ code: z.string().optional() }).parse(await response.json()).code;

const unzip = async (
  response: Response,
): Promise<Record<string, Uint8Array>> => {
  expect(response.headers.get("content-type")).toBe("application/zip");

  return unzipSync(new Uint8Array(await response.arrayBuffer()));
};

const textOf = (entry: Uint8Array | undefined): string =>
  strFromU8(entry ?? new Uint8Array());

const sha256 = (bytes: Uint8Array): string =>
  createHash("sha256").update(bytes).digest("hex");

// The names of an archive that hold `part`.
const pathsWith = (files: Record<string, Uint8Array>, part: string): string[] =>
  Object.keys(files).filter((path) => path.includes(part));

// A raw client that sends one GET, reads the first chunk and pauses: the
// backend's stream stops on backpressure and stays open.
const holdExport = async (user: User, path: string): Promise<Socket> => {
  const socket = connectSocket({ host: "127.0.0.1", port: backend.port });

  sockets.push(socket);

  const status = await new Promise<number>((resolve, reject) => {
    socket.once("data", (chunk: Buffer) => {
      socket.pause();
      resolve(
        Number(/^HTTP\/1\.1 (\d{3})/.exec(chunk.toString("latin1"))?.[1]),
      );
    });
    socket.once("error", reject);
    socket.write(
      `GET ${path} HTTP/1.1\r\nHost: 127.0.0.1\r\nAuthorization: Bearer ${user.token}\r\nAccept: */*\r\n\r\n`,
    );
  });

  expect(status).toBe(200);

  return socket;
};

const dropExport = (socket: Socket): void => {
  socket.destroy();
};

// ----- lifecycle -----

beforeAll(async () => {
  await backend.start();
}, LOCK_WAIT_TIMEOUT_MS);

afterEach(async () => {
  for (const provider of providers.splice(0)) provider.destroy();
  for (const socket of sockets.splice(0)) socket.destroy();

  const ids = userIds.splice(0);

  if (ids.length > 0) {
    await deleteTestUsers(ids);
  }
});

afterAll(async () => {
  await backend.stop();
  await lockConnection.end();
});

describe("export of one document", () => {
  test(
    "owner, editor and viewer download Markdown and HTML; a stranger and no session are refused",
    async () => {
      const owner = await signUp("owner");
      const editor = await signUp("editor");
      const viewer = await signUp("viewer");
      const stranger = await signUp("stranger");
      const made = await createDocument(owner);

      await shareDocument(owner, made.id, editor, "editor");
      await shareDocument(owner, made.id, viewer, "viewer");

      for (const user of [owner, editor, viewer]) {
        const markdown = await get(user, singleUrl(made.id, "markdown"));

        expect(markdown.status).toBe(200);
        expect(markdown.headers.get("content-type")).toContain("text/markdown");
        expect(markdown.headers.get("content-disposition")).toContain(
          "attachment",
        );
        expect(markdown.headers.get("x-content-type-options")).toBe("nosniff");
        expect(markdown.headers.get("cache-control")).toBe("private, no-store");

        const text = await markdown.text();

        expect(text).toContain(`# ${made.title}`);
        expect(text).toContain(made.text);

        const html = await get(user, singleUrl(made.id, "html"));

        expect(html.status).toBe(200);
        expect(html.headers.get("content-type")).toContain("text/html");
        expect(html.headers.get("content-security-policy")).toBe(
          "default-src 'none'; sandbox",
        );
        expect(await html.text()).toContain(made.text);
      }

      const refused = await get(stranger, singleUrl(made.id, "markdown"));

      expect(refused.status).toBe(404);
      expect((await call("GET", singleUrl(made.id, "markdown"))).status).toBe(
        401,
      );
      expect((await call("GET", setUrl({ scope: "account" }))).status).toBe(
        401,
      );
      expect((await get(owner, singleUrl(made.id, "pdf"))).status).toBe(422);
    },
    TEST_TIMEOUT,
  );

  test(
    "Trash: 404 for a member, 409 for the owner on both routes, the account export keeps it in Trash/",
    async () => {
      const owner = await signUp("owner");
      const member = await signUp("member");
      const made = await createDocument(owner);

      await shareDocument(owner, made.id, member, "viewer");
      await post(owner, "/documents/trash", { ids: [made.id] }, 200);

      expect((await get(member, singleUrl(made.id, "markdown"))).status).toBe(
        404,
      );
      expect((await get(member, selectionUrl([made.id]))).status).toBe(404);

      for (const path of [
        singleUrl(made.id, "markdown"),
        singleUrl(made.id, "markdown", true),
        selectionUrl([made.id]),
        selectionUrl([made.id], true),
      ]) {
        const response = await get(owner, path);

        expect(response.status).toBe(409);
        expect(await codeOf(response)).toBe("document-in-trash");
      }

      const account = await unzip(
        await get(owner, setUrl({ scope: "account" })),
      );
      const [trashed] = pathsWith(account, made.title);

      expect(trashed?.startsWith("Trash/")).toBe(true);
      expect(textOf(account[trashed ?? ""])).toContain(made.text);
    },
    TEST_TIMEOUT,
  );

  test(
    "an accepted change of an open room that is not written yet is in the export",
    async () => {
      const owner = await signUp("owner");
      const made = await createDocument(owner);
      const provider = await openRoom(made.id, owner.token);
      const word = uniqueWord();
      const paragraph = new Y.XmlElement("paragraph");

      paragraph.insert(0, [new Y.XmlText(word)]);
      fragmentOf(provider).insert(fragmentOf(provider).length, [paragraph]);

      let text = "";

      await waitFor(async () => {
        text = await (await get(owner, singleUrl(made.id, "markdown"))).text();

        return text.includes(word);
      }, 1500);

      expect(text).toContain(word);
    },
    TEST_TIMEOUT,
  );

  test(
    "a zip holds assets/ by their bytes and reports a file gone from the disk",
    async () => {
      const owner = await signUp("owner");
      const made = await createDocument(owner);
      const bytes = crypto.getRandomValues(new Uint8Array(5000));
      const present = await upload(owner, made.id, bytes, "report.bin");
      const gone = await upload(
        owner,
        made.id,
        new Uint8Array([1, 2, 3]),
        "gone.bin",
      );

      await addFileNodes(owner, made.id, [
        { id: present.id, name: "report.bin", size: present.size },
        { id: gone.id, name: "gone.bin", size: gone.size },
      ]);

      const [row] = await database.client
        .select()
        .from(documentAttachmentModel)
        .where(eq(documentAttachmentModel.id, gone.id));
      const key = row?.storageKey ?? "";

      await rm(join(backend.directory, key.slice(0, 2), key.slice(2, 4), key), {
        force: true,
      });

      for (const format of ["markdown", "html"]) {
        const files = await unzip(await get(owner, singleUrl(made.id, format)));
        const asset = files[`assets/${present.id}-report.bin`];

        expect(asset).toBeDefined();
        expect(sha256(asset ?? new Uint8Array())).toBe(sha256(bytes));
        expect(pathsWith(files, `${gone.id}-gone.bin`)).toEqual([]);

        const documentPath = Object.keys(files).find(
          (path) => !path.startsWith("assets/") && path !== "export-report.txt",
        );

        expect(textOf(files[documentPath ?? ""])).toContain(
          "File unavailable: gone.bin",
        );
        expect(textOf(files["export-report.txt"])).toContain(
          `File unavailable: gone.bin (${gone.id})`,
        );
      }
    },
    TEST_TIMEOUT,
  );

  test(
    "preflight spends no token and answers the same refusals; the 61st download is 429",
    async () => {
      const owner = await signUp("owner");
      const stranger = await signUp("stranger");
      const made = await createDocument(owner);

      for (
        let count = 0;
        count < ExportLimit.DOCUMENT_PER_MINUTE + 5;
        count++
      ) {
        const response = await get(owner, singleUrl(made.id, "markdown", true));

        expect(response.status).toBe(204);
        expect(await response.text()).toBe("");
      }

      expect(
        (await get(stranger, singleUrl(made.id, "markdown", true))).status,
      ).toBe(404);

      for (let count = 0; count < ExportLimit.DOCUMENT_PER_MINUTE; count++) {
        const response = await get(owner, singleUrl(made.id, "markdown"));

        expect(response.status).toBe(200);
        await response.arrayBuffer();
      }

      const limited = await get(owner, singleUrl(made.id, "markdown"));

      expect(limited.status).toBe(429);
      expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
      expect(
        (await get(owner, singleUrl(made.id, "markdown", true))).status,
      ).toBe(429);
    },
    TEST_TIMEOUT,
  );
});

describe("export of a set", () => {
  test(
    "account: own documents in any state in their places, nothing of another's",
    async () => {
      const owner = await signUp("owner");
      const other = await signUp("other");
      const active = await createDocument(owner);
      const archived = await createDocument(owner);
      const trashed = await createDocument(owner);
      const inSpace = await createDocument(owner);
      const foreign = await createDocument(other);
      const space = await createSpace(owner);

      await shareDocument(other, foreign.id, owner, "editor");
      await post(owner, "/documents/archive", { ids: [archived.id] });
      await post(owner, "/documents/trash", { ids: [trashed.id] }, 200);
      await post(owner, "/documents/move", {
        ids: [inSpace.id],
        spaceId: space.id,
      });

      const files = await unzip(await get(owner, setUrl({ scope: "account" })));

      expect(
        pathsWith(files, active.title).map((p) => p.includes("/")),
      ).toEqual([false]);
      expect(pathsWith(files, archived.title)[0]?.startsWith("Archive/")).toBe(
        true,
      );
      expect(pathsWith(files, trashed.title)[0]?.startsWith("Trash/")).toBe(
        true,
      );
      expect(
        pathsWith(files, inSpace.title)[0]?.startsWith(`${space.name}/`),
      ).toBe(true);
      expect(pathsWith(files, foreign.title)).toEqual([]);
      expect(
        Object.values(files).some((file) =>
          textOf(file).includes(foreign.text),
        ),
      ).toBe(false);
    },
    TEST_TIMEOUT,
  );

  test(
    "space: the owner and a member get its documents, a stranger is 404; selection of an unreadable id is 404",
    async () => {
      const owner = await signUp("owner");
      const member = await signUp("member");
      const stranger = await signUp("stranger");
      const made = await createDocument(owner);
      const outside = await createDocument(owner);
      const space = await createSpace(owner);

      await post(owner, "/documents/move", {
        ids: [made.id],
        spaceId: space.id,
      });
      await joinSpace(owner, space.id, member);

      for (const user of [owner, member]) {
        const files = await unzip(
          await get(user, setUrl({ scope: "space", space: space.id })),
        );

        expect(pathsWith(files, made.title)).toHaveLength(1);
        expect(pathsWith(files, outside.title)).toEqual([]);
      }

      expect(
        (await get(stranger, setUrl({ scope: "space", space: space.id })))
          .status,
      ).toBe(404);
      expect((await get(stranger, selectionUrl([outside.id]))).status).toBe(
        404,
      );
      expect(
        (await get(owner, selectionUrl([made.id, outside.id]))).status,
      ).toBe(200);
    },
    TEST_TIMEOUT,
  );

  test(
    "429 comes after 404 and 409 (they spend no token); preflights spend none; the 11th set in an hour is 429 with Retry-After",
    async () => {
      const owner = await signUp("owner");
      const made = await createDocument(owner);
      const trashed = await createDocument(owner);

      await post(owner, "/documents/trash", { ids: [trashed.id] }, 200);

      for (let count = 0; count < ExportLimit.SET_PER_HOUR + 5; count++) {
        expect(
          (await get(owner, selectionUrl([crypto.randomUUID()]))).status,
        ).toBe(404);
        expect((await get(owner, selectionUrl([trashed.id]))).status).toBe(409);
        expect((await get(owner, selectionUrl([made.id], true))).status).toBe(
          204,
        );
      }

      for (let count = 0; count < ExportLimit.SET_PER_HOUR; count++) {
        const response = await get(owner, selectionUrl([made.id]));

        expect(response.status).toBe(200);
        await response.arrayBuffer();
      }

      const limited = await get(owner, selectionUrl([made.id]));

      expect(limited.status).toBe(429);
      expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
      expect((await get(owner, selectionUrl([made.id], true))).status).toBe(
        429,
      );
      // A refusal of the earlier steps still goes first.
      expect(
        (await get(owner, selectionUrl([crypto.randomUUID()]))).status,
      ).toBe(404);
    },
    TEST_TIMEOUT,
  );

  test(
    "one set at a time per user (409), the stream's end by a dropped client frees the place",
    async () => {
      const owner = await signUp("owner");
      const made = await createDocument(owner);
      const big = await upload(
        owner,
        made.id,
        new Uint8Array(BIG_FILE_BYTES),
        "big.bin",
      );

      await addFileNodes(owner, made.id, [
        { id: big.id, name: "big.bin", size: big.size },
      ]);

      const held = await holdExport(owner, selectionUrl([made.id]));

      await Bun.sleep(300);

      const second = await get(owner, selectionUrl([made.id]));

      expect(second.status).toBe(409);
      expect(await codeOf(second)).toBe("export-in-progress");

      const preflight = await get(owner, selectionUrl([made.id], true));

      expect(preflight.status).toBe(409);
      expect(await codeOf(preflight)).toBe("export-in-progress");
      // One document's export has no such counter.
      expect(
        (await get(owner, singleUrl(made.id, "markdown", true))).status,
      ).toBe(204);

      dropExport(held);
      await waitFor(
        async () =>
          (await get(owner, selectionUrl([made.id], true))).status === 204,
      );

      const again = await get(owner, selectionUrl([made.id]));

      expect(again.status).toBe(200);
      await again.arrayBuffer();
    },
    TEST_TIMEOUT,
  );

  test(
    "four sets at once in the process, the fifth is 503 export-busy; dropping clients frees them",
    async () => {
      const owner = await signUp("owner");
      const made = await createDocument(owner);
      const big = await upload(
        owner,
        made.id,
        new Uint8Array(BIG_FILE_BYTES),
        "big.bin",
      );

      await addFileNodes(owner, made.id, [
        { id: big.id, name: "big.bin", size: big.size },
      ]);

      const members: User[] = [];

      for (let count = 0; count <= ExportLimit.SET_PER_PROCESS; count++) {
        const member = await signUp(`member${count}`);

        await shareDocument(owner, made.id, member, "viewer");
        members.push(member);
      }

      const held: Socket[] = [];

      for (const member of members.slice(0, ExportLimit.SET_PER_PROCESS)) {
        held.push(await holdExport(member, selectionUrl([made.id])));
      }

      await Bun.sleep(300);

      const fifth = members[ExportLimit.SET_PER_PROCESS] as User;
      const busy = await get(fifth, selectionUrl([made.id]));

      expect(busy.status).toBe(503);
      expect(await codeOf(busy)).toBe("export-busy");
      expect(busy.headers.get("retry-after")).toBe(
        String(ExportLimit.BUSY_RETRY_AFTER_SECONDS),
      );
      expect((await get(fifth, selectionUrl([made.id], true))).status).toBe(
        503,
      );

      for (const socket of held) dropExport(socket);

      await waitFor(
        async () =>
          (await get(fifth, selectionUrl([made.id], true))).status === 204,
      );

      const response = await get(fifth, selectionUrl([made.id]));

      expect(response.status).toBe(200);
      await response.arrayBuffer();
    },
    TEST_TIMEOUT,
  );
});
