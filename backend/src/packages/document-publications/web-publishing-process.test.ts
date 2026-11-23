import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  attachmentValidationSchema,
  AuthForwardedHeader,
  COLLABORATION_FRAGMENT_NAME,
  COLLABORATION_PROTOCOL_VERSION,
  collaborationTicketResponseValidationSchema,
  CollaborationYjsMessageType,
  documentContentToYXmlFragment,
  documentContentValidationSchema,
  documentResponseValidationSchema,
  encodeCollaborationState,
  getDocumentSchemaVersion,
  publishedDocumentValidationSchema,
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
import { documentPublicationModel } from "./document-publication.model";
import { config } from "~/libs/packages/config/config";
import { database } from "~/libs/packages/database/database";
import {
  deleteTestUsers,
  LOCK_WAIT_TIMEOUT_MS,
} from "~/libs/test-helpers/test-helpers";
import { documentModel } from "~/packages/documents/document.model";

// Ticket web-publishing/06: the web-publishing epic (ADR-0029) on the real
// system. Every test talks HTTP, and where a room matters websocket, to a
// separate backend process (`bun run src/index.ts` on driftless_test, an
// ATTACHMENTS_DIR of its own, WEB_PUBLISHING_ENABLED=true, output captured).
// The guest calls carry no cookie and no Authorization header.
//
// Every guest answer and the whole output of the process are checked at the
// end: no document id, no owner id, email or name, no comment text, and no
// token in the output.

const BACKEND_DIRECTORY = `${import.meta.dir}/../../..`;
const ORIGIN = config.collaboration.frontendOrigin;
const RUN = crypto.randomUUID().slice(0, 8);
const PASSWORD = "lovelace1";
const WAIT = 10_000;
const TEST_TIMEOUT = 60_000;
// A starting backend runs the retention purges and the attachment sweeper at
// once over every row of the shared driftless_test, so it starts while the
// locks of the tests that seed such rows are held, in their order, and they
// are let go when it first answers.
const START_LOCK_KEYS = [5_005_004, 5_005_003, 5_005_002];
const TOKEN_BUCKET_WARNING = "Published pages: a page's token bucket is empty";

const userIds: string[] = [];
const providers: WebsocketProvider[] = [];
// What no guest answer and no line of the process output may carry.
const secrets = new Set<string>();
// The tokens made by this file: none may appear in the process output.
const tokens = new Set<string>();
// Every answer a guest got: its body text.
const guestBodies: string[] = [];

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

const collect = async (
  stream: ReadableStream<Uint8Array>,
  into: string[],
): Promise<void> => {
  const decoder = new TextDecoder();

  for await (const chunk of stream) into.push(decoder.decode(chunk));
};

class Backend {
  public readonly port = freePort();

  public directory = "";

  public readonly output: string[] = [];

  private process: ReturnType<typeof Bun.spawn> | null = null;

  public get base(): string {
    return `http://127.0.0.1:${this.port}`;
  }

  public async start(): Promise<void> {
    this.directory = await mkdtemp(join(tmpdir(), "web-publishing-process-"));

    for (const key of START_LOCK_KEYS) {
      await lockConnection`SELECT pg_advisory_lock(${key})`;
    }

    try {
      const process = Bun.spawn(["bun", "run", "src/index.ts"], {
        cwd: BACKEND_DIRECTORY,
        env: {
          ...Bun.env,
          ATTACHMENTS_DIR: this.directory,
          DATABASE_URL: Bun.env["TEST_DATABASE_URL"] ?? "",
          FRONTEND_ORIGIN: ORIGIN,
          PORT: String(this.port),
          WEB_PUBLISHING_ENABLED: "true",
        },
        stderr: "pipe",
        stdout: "pipe",
      });

      this.process = process;
      void collect(process.stdout, this.output);
      void collect(process.stderr, this.output);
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

type User = { email: string; fullName: string; id: string; token: string };

const call = async (
  method: string,
  path: string,
  token?: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<Response> =>
  await fetch(`${backend.base}${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
      ...headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

const sessionAnswer = z.object({
  user: z.object({ id: z.guid() }),
  session: z.object({ token: z.string() }),
});

const signUp = async (label: string): Promise<User> => {
  const email = `web-publishing-process-${RUN}-${label}-${crypto.randomUUID()}@example.com`;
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
  secrets.add(fullName);
  secrets.add(email);
  secrets.add(body.user.id);

  return { email, fullName, id: body.user.id, token: body.session.token };
};

const uniqueWord = (): string => `zq${crypto.randomUUID().replaceAll("-", "")}`;

const stateOf = (title: string, text: string): string => {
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

  return encodeCollaborationState(Y.encodeStateAsUpdate(doc));
};

type Page = { documentId: string; owner: User; text: string; title: string };

const createDocument = async (owner: User): Promise<Page> => {
  const title = uniqueWord();
  const text = uniqueWord();
  const response = await call("POST", "/documents", owner.token, {
    state: stateOf(title, text),
  });

  expect(response.status).toBe(201);

  const { id } = documentResponseValidationSchema.parse(await response.json());

  secrets.add(id);

  return { documentId: id, owner, text, title };
};

type Publication = {
  isCurrent: boolean;
  publishedAt: string;
  token: string;
  updatedAt: string;
};

const publicationSchema = z.object({
  publication: z
    .object({
      isCurrent: z.boolean(),
      publishedAt: z.string(),
      token: z.string(),
      updatedAt: z.string(),
    })
    .nullable(),
});

const publish = async (
  page: Page,
  expected: 200 | 201 = 201,
): Promise<Publication> => {
  const response = await call(
    "PUT",
    `/documents/${page.documentId}/publication`,
    page.owner.token,
  );

  expect(response.status).toBe(expected);

  const { publication } = publicationSchema.parse(await response.json());

  if (publication === null) throw new Error("No publication.");

  tokens.add(publication.token);

  return publication;
};

const readPublication = async (page: Page): Promise<Publication | null> => {
  const response = await call(
    "GET",
    `/documents/${page.documentId}/publication`,
    page.owner.token,
  );

  expect(response.status).toBe(200);

  return publicationSchema.parse(await response.json()).publication;
};

// A guest: no cookie, no Authorization, an address of its own unless named.
const guest = async (
  path: string,
  {
    address,
    headers,
  }: { address?: string; headers?: Record<string, string> } = {},
): Promise<Response> => {
  const response = await fetch(`${backend.base}${path}`, {
    headers: {
      [AuthForwardedHeader.CLIENT_ADDRESS]: address ?? crypto.randomUUID(),
      ...headers,
    },
  });

  const contentType = response.headers.get("content-type") ?? "";

  if (contentType.includes("json")) {
    guestBodies.push(await response.clone().text());
  }

  return response;
};

const getPage = async (token: string, address?: string): Promise<Response> =>
  await guest(`/published/${token}`, address === undefined ? {} : { address });

const readPage = async (token: string) =>
  publishedDocumentValidationSchema.parse(await (await getPage(token)).json());

const NOT_FOUND_HEADERS = [
  "cache-control",
  "content-type",
  "referrer-policy",
  "x-robots-tag",
] as const;

const expectNotFound = async (response: Response): Promise<void> => {
  expect(response.status).toBe(404);
  expect(await response.json()).toEqual({ message: "Page not found" });

  for (const name of NOT_FOUND_HEADERS) {
    expect(response.headers.get(name)).toBe(reference.headers.get(name));
  }
};

// The pattern every "no" is compared with: the shape of a bad token.
let reference: Response;

// A PNG header of 4 by 3 pixels: the server reads no more.
const png = (): Uint8Array => {
  const bytes = new Uint8Array(64);
  const view = new DataView(bytes.buffer);

  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  view.setUint32(8, 13);
  bytes.set([0x49, 0x48, 0x44, 0x52], 12);
  view.setUint32(16, 4);
  view.setUint32(20, 3);
  bytes.set([1, 2, 3, 4], 40);

  return bytes;
};

const upload = async (
  owner: User,
  documentId: string,
  body: Uint8Array,
  name: string,
): Promise<string> => {
  const response = await fetch(
    `${backend.base}/documents/${documentId}/attachments`,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${owner.token}`,
        "content-length": String(body.byteLength),
        "x-attachment-name": encodeURIComponent(name),
      },
      body,
    },
  );

  expect(response.status).toBe(201);

  return attachmentValidationSchema.parse(await response.json()).id;
};

type Client = { provider: WebsocketProvider };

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

  return { provider };
};

const appendParagraph = (client: Client, text: string): void => {
  const fragment = client.provider.doc.getXmlFragment(
    COLLABORATION_FRAGMENT_NAME,
  );
  const paragraph = new Y.XmlElement("paragraph");
  const run = new Y.XmlText();

  run.insert(0, text);
  paragraph.insert(0, [run]);
  fragment.insert(fragment.length, [paragraph]);
};

const liveContains = async (page: Page, word: string): Promise<boolean> => {
  const response = await call(
    "GET",
    `/documents/${page.documentId}`,
    page.owner.token,
  );

  return (await response.text()).includes(word);
};

type Media = {
  fileId: string;
  foreignId: string;
  notInSnapshotId: string;
  pictureId: string;
};

// A document with a picture and a text file in its text (inserted through a
// room, as the editor does), and a picture of the document the text does not
// name.
const addMedia = async (page: Page): Promise<Media> => {
  const pictureId = await upload(page.owner, page.documentId, png(), "p.png");
  const fileId = await upload(
    page.owner,
    page.documentId,
    new TextEncoder().encode("plain text"),
    "note.txt",
  );
  const notInSnapshotId = await upload(
    page.owner,
    page.documentId,
    png(),
    "other.png",
  );
  const client = await connect(page.documentId, page.owner.token);
  const fragment = client.provider.doc.getXmlFragment(
    COLLABORATION_FRAGMENT_NAME,
  );
  const image = new Y.XmlElement("image");
  const file = new Y.XmlElement("file");
  const marker = uniqueWord();

  image.setAttribute("attachmentId", pictureId);
  image.setAttribute("alt", "A picture");
  file.setAttribute("attachmentId", fileId);
  file.setAttribute("name", "note.txt");
  // The editor stores the size as a number; the typings only know strings.
  file.setAttribute("size", 10 as unknown as string);
  fragment.insert(fragment.length, [image, file]);
  appendParagraph(client, marker);
  await waitFor(() => liveContains(page, marker));
  client.provider.destroy();

  const other = await createDocument(page.owner);
  const foreignId = await upload(page.owner, other.documentId, png(), "f.png");

  return { fileId, foreignId, notInSnapshotId, pictureId };
};

const trash = async (owner: User, ids: string[]): Promise<Response> =>
  await call("POST", "/documents/trash", owner.token, { ids });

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

beforeAll(async () => {
  await backend.start();
  reference = await guest("/published/not-a-token");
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
    const output = backend.output.join("");

    // The process printed nothing that names a page, a person or a text.
    for (const token of tokens) expect(output).not.toContain(token);

    for (const secret of secrets) {
      expect(output).not.toContain(secret);

      for (const body of guestBodies) expect(body).not.toContain(secret);
    }

    // The token bucket warned once (the test of 601 requests), and no other
    // line of the guest code is a warning.
    expect(output.split(TOKEN_BUCKET_WARNING).length - 1).toBe(1);
  } finally {
    await backend.stop();
    await lockConnection.end();
  }
});

describe("a guest reads a published page", () => {
  test(
    "the owner publishes; a guest and another signed-in user read the same page and the picture; members cannot publish",
    async () => {
      const owner = await signUp("owner");
      const stranger = await signUp("stranger");
      const editor = await signUp("editor");
      const viewer = await signUp("viewer");
      const page = await createDocument(owner);
      const media = await addMedia(page);
      const comment = await call(
        "POST",
        `/documents/${page.documentId}/comments`,
        owner.token,
        {
          requestId: crypto.randomUUID(),
          generation: (
            await database.client
              .select({ generation: documentModel.generation })
              .from(documentModel)
              .where(eq(documentModel.id, page.documentId))
          )[0]?.generation,
          anchor: {
            start: Buffer.from(
              Y.encodeRelativePosition(
                Y.createRelativePositionFromTypeIndex(
                  new Y.Doc().getXmlFragment(COLLABORATION_FRAGMENT_NAME),
                  0,
                ),
              ),
            ).toString("base64"),
            end: Buffer.from(
              Y.encodeRelativePosition(
                Y.createRelativePositionFromTypeIndex(
                  new Y.Doc().getXmlFragment(COLLABORATION_FRAGMENT_NAME),
                  0,
                ),
              ),
            ).toString("base64"),
          },
          quote: "q",
          body: (() => {
            const body = uniqueWord();

            secrets.add(body);

            return body;
          })(),
        },
      );

      expect(comment.status).toBe(201);

      await share(owner, page.documentId, editor, "editor");
      await share(owner, page.documentId, viewer, "viewer");

      for (const member of [editor, viewer]) {
        for (const method of ["PUT", "DELETE"]) {
          expect(
            (
              await call(
                method,
                `/documents/${page.documentId}/publication`,
                member.token,
              )
            ).status,
          ).toBe(403);
        }
      }

      const publication = await publish(page);

      expect(publication.isCurrent).toBe(true);

      const guestPage = await getPage(publication.token);

      expect(guestPage.status).toBe(200);
      expect(guestPage.headers.get("cache-control")).toBe("no-store");
      expect(guestPage.headers.get("x-robots-tag")).toBe(
        "noindex, nofollow, noarchive",
      );
      expect(guestPage.headers.get("referrer-policy")).toBe("no-referrer");

      const parsed = publishedDocumentValidationSchema.parse(
        await guestPage.json(),
      );

      expect(parsed.title).toBe(page.title);
      expect(JSON.stringify(parsed.content)).toContain(page.text);
      expect(JSON.stringify(parsed.content)).toContain(media.pictureId);

      // Another signed-in user sends a session; the answer is the same.
      const withSession = await fetch(
        `${backend.base}/published/${publication.token}`,
        {
          headers: {
            authorization: `Bearer ${stranger.token}`,
            [AuthForwardedHeader.CLIENT_ADDRESS]: crypto.randomUUID(),
          },
        },
      );

      expect(await withSession.json()).toEqual(parsed);

      // The picture of the snapshot.
      const picture = await guest(
        `/published/${publication.token}/attachments/${media.pictureId}`,
      );
      const bytes = new Uint8Array(await picture.arrayBuffer());

      expect(picture.status).toBe(200);
      expect(bytes).toEqual(png().slice(0, bytes.length));
      expect(picture.headers.get("cache-control")).toBe("private, no-cache");
      expect(picture.headers.get("x-content-type-options")).toBe("nosniff");
      expect(picture.headers.get("content-security-policy")).toBe(
        "default-src 'none'; sandbox; frame-ancestors 'none'",
      );
      expect(picture.headers.get("x-robots-tag")).toBe(
        "noindex, nofollow, noarchive",
      );
      expect(picture.headers.get("referrer-policy")).toBe("no-referrer");

      const etag = picture.headers.get("etag");

      expect(etag).not.toBeNull();
      expect(
        (
          await guest(
            `/published/${publication.token}/attachments/${media.pictureId}`,
            { headers: { "if-none-match": etag ?? "" } },
          )
        ).status,
      ).toBe(304);

      // Not pictures of this page.
      for (const id of [
        media.foreignId,
        media.notInSnapshotId,
        media.fileId,
        crypto.randomUUID(),
        "not-an-id",
      ]) {
        await expectNotFound(
          await guest(`/published/${publication.token}/attachments/${id}`),
        );
      }

      // Another published page's picture does not open through this token.
      const other = await createDocument(owner);
      const otherMedia = await addMedia(other);
      const otherPublication = await publish(other);

      expect(
        (
          await guest(
            `/published/${otherPublication.token}/attachments/${otherMedia.pictureId}`,
          )
        ).status,
      ).toBe(200);
      await expectNotFound(
        await guest(
          `/published/${publication.token}/attachments/${otherMedia.pictureId}`,
        ),
      );

      // Only the owner reads the publication; the member's GET is 403.
      expect(
        (
          await call(
            "GET",
            `/documents/${page.documentId}/publication`,
            editor.token,
          )
        ).status,
      ).toBe(403);
    },
    TEST_TIMEOUT,
  );

  test(
    "a change in an open room makes the page not current; Update keeps the token and the guest sees the new text",
    async () => {
      const owner = await signUp("owner");
      const page = await createDocument(owner);
      const publication = await publish(page);
      const client = await connect(page.documentId, owner.token);
      const added = uniqueWord();

      appendParagraph(client, added);
      await waitFor(() => liveContains(page, added));

      expect((await readPublication(page))?.isCurrent).toBe(false);
      expect(
        JSON.stringify((await readPage(publication.token)).content),
      ).not.toContain(added);

      const updated = await publish(page, 200);

      expect(updated.token).toBe(publication.token);
      expect((await readPublication(page))?.isCurrent).toBe(true);
      expect(
        JSON.stringify((await readPage(publication.token)).content),
      ).toContain(added);
    },
    TEST_TIMEOUT,
  );

  test(
    "Unpublish makes the next request a 404; publishing again makes a new token and the old one stays 404",
    async () => {
      const owner = await signUp("owner");
      const page = await createDocument(owner);
      const first = await publish(page);

      expect(
        (
          await call(
            "DELETE",
            `/documents/${page.documentId}/publication`,
            owner.token,
          )
        ).status,
      ).toBe(204);
      await expectNotFound(await getPage(first.token));

      const second = await publish(page);

      expect(second.token).not.toBe(first.token);
      expect((await getPage(second.token)).status).toBe(200);
      await expectNotFound(await getPage(first.token));
    },
    TEST_TIMEOUT,
  );

  test(
    "Trash unpublishes at once and says which; a repeat says nothing; Restore brings no page back; archive keeps it",
    async () => {
      const owner = await signUp("owner");
      const page = await createDocument(owner);
      const publication = await publish(page);

      expect(
        (
          await call("POST", "/documents/archive", owner.token, {
            ids: [page.documentId],
          })
        ).status,
      ).toBe(204);
      expect((await getPage(publication.token)).status).toBe(200);
      expect(
        (
          await call("POST", "/documents/unarchive", owner.token, {
            ids: [page.documentId],
          })
        ).status,
      ).toBe(204);

      const moved = await trash(owner, [page.documentId]);

      expect(moved.status).toBe(200);
      expect(await moved.json()).toEqual({ unpublishedIds: [page.documentId] });
      await expectNotFound(await getPage(publication.token));
      expect(await (await trash(owner, [page.documentId])).json()).toEqual({
        unpublishedIds: [],
      });
      expect(
        (
          await call("POST", "/documents/restore", owner.token, {
            ids: [page.documentId],
          })
        ).status,
      ).toBe(204);
      await expectNotFound(await getPage(publication.token));
      expect(await readPublication(page)).toBeNull();
    },
    TEST_TIMEOUT,
  );

  test(
    "a publication row of a document in Trash, put in by hand, is still a 404 (the second guard)",
    async () => {
      const owner = await signUp("owner");
      const page = await createDocument(owner);

      expect((await trash(owner, [page.documentId])).status).toBe(200);

      const token = Buffer.from(
        crypto.getRandomValues(new Uint8Array(32)),
      ).toString("base64url");

      tokens.add(token);
      await database.client.insert(documentPublicationModel).values({
        documentId: page.documentId,
        token,
        title: page.title,
        content: { type: "doc", content: [{ type: "paragraph" }] },
        contentHash: "0".repeat(64),
      });

      await expectNotFound(await getPage(token));
    },
    TEST_TIMEOUT,
  );

  test(
    "purge and the deletion of the account take the page with them",
    async () => {
      const owner = await signUp("owner");
      const purged = await createDocument(owner);
      const kept = await createDocument(owner);
      const purgedPublication = await publish(purged);
      const keptPublication = await publish(kept);

      // Purge needs Trash; a row put back by hand shows the cascade, not the
      // Trash delete.
      expect((await trash(owner, [purged.documentId])).status).toBe(200);
      expect(
        (
          await call("POST", "/documents/purge", owner.token, {
            ids: [purged.documentId],
          })
        ).status,
      ).toBe(204);
      await expectNotFound(await getPage(purgedPublication.token));
      expect(
        await database.client
          .select()
          .from(documentPublicationModel)
          .where(eq(documentPublicationModel.documentId, purged.documentId)),
      ).toHaveLength(0);

      expect((await getPage(keptPublication.token)).status).toBe(200);

      const deleted = await call("POST", "/account/delete", owner.token, {
        email: owner.email,
        password: PASSWORD,
      });

      expect(deleted.status).toBe(204);
      await expectNotFound(await getPage(keptPublication.token));
      expect(
        await database.client
          .select()
          .from(documentPublicationModel)
          .where(eq(documentPublicationModel.documentId, kept.documentId)),
      ).toHaveLength(0);
    },
    TEST_TIMEOUT,
  );

  test(
    "every refusal is the same 404, even an unknown token that is well shaped",
    async () => {
      const unknown = Buffer.from(
        crypto.getRandomValues(new Uint8Array(32)),
      ).toString("base64url");

      for (const token of ["x", "not-a-token", "a".repeat(44), unknown]) {
        await expectNotFound(await getPage(token));
      }

      await expectNotFound(
        await guest(`/published/${unknown}/attachments/${crypto.randomUUID()}`),
      );
    },
    TEST_TIMEOUT,
  );
});

describe("limits", () => {
  test(
    "the 61st page from one address is a 429 with Retry-After; other addresses are unaffected",
    async () => {
      const owner = await signUp("owner");
      const page = await createDocument(owner);
      const publication = await publish(page);
      const address = `limit-${crypto.randomUUID()}`;

      for (let index = 0; index < 60; index += 1) {
        expect((await getPage(publication.token, address)).status).toBe(200);
      }

      const refused = await getPage(publication.token, address);

      expect(refused.status).toBe(429);
      expect(refused.headers.get("retry-after")).not.toBeNull();
      expect(await refused.json()).toEqual({
        message: "Too many attempts. Try again later.",
      });
      expect((await getPage(publication.token)).status).toBe(200);
    },
    TEST_TIMEOUT,
  );

  test(
    "a flood for one token from different addresses is all 200 and makes one warning",
    async () => {
      const owner = await signUp("owner");
      const page = await createDocument(owner);
      const publication = await publish(page);
      // The bucket refills evenly (10 a second), so the 601st request must
      // come within moments of the first: batches in parallel. 14 addresses
      // of 57 stay under the address limit of 60.
      const addresses = Array.from(
        { length: 14 },
        () => `flood-${crypto.randomUUID()}`,
      );
      const total = 798;

      for (let start = 0; start < total; start += 133) {
        const statuses = await Promise.all(
          Array.from({ length: 133 }, async (_, offset) => {
            const response = await getPage(
              publication.token,
              addresses[(start + offset) % addresses.length],
            );

            await response.arrayBuffer();

            return response.status;
          }),
        );

        for (const status of statuses) expect(status).toBe(200);
      }

      await waitFor(() =>
        backend.output.join("").includes(TOKEN_BUCKET_WARNING),
      );
    },
    TEST_TIMEOUT * 2,
  );
});
