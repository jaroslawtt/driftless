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
  encodeCollaborationState,
  getDocumentSchemaVersion,
  sanitizeDocumentContent,
  spaceLinkJoinValidationSchema,
  spaceListValidationSchema,
  spaceSharingValidationSchema,
  spaceValidationSchema,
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

// Ticket spaces/06: spaces on the real system (ADR-0020). Every test talks
// HTTP and websocket to a separate backend process (`bun run src/index.ts`,
// driftless_test) with y-websocket clients, so the rooms, the recompute of
// roles after the commit and the closing of connections are the real ones.
// Users are throwaway and only their rows are deleted (spaces, documents and
// members cascade). Words are random per test: the database is shared by
// every worktree.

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
    email: `spaces-process-${crypto.randomUUID()}@example.com`,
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
type Role = "editor" | "viewer";

const createSpace = async (
  backend: Backend,
  owner: User,
  name = "Team space",
): Promise<string> => {
  const response = await call(backend, "POST", "/spaces", owner.token, {
    name,
  });

  expect(response.status).toBe(201);

  return spaceValidationSchema.parse(await response.json()).id;
};

// The owner turns the space link on with `role`; `user` opens it.
const joinSpace = async (
  backend: Backend,
  owner: User,
  spaceId: string,
  user: User,
  role: Role,
): Promise<void> => {
  const link = await call(
    backend,
    "PUT",
    `/spaces/${spaceId}/share-link`,
    owner.token,
    { role },
  );
  const { token } = z.object({ token: z.string() }).parse(await link.json());
  const joined = await call(
    backend,
    "POST",
    `/space-links/${token}/join`,
    user.token,
  );

  expect(joined.status).toBe(200);
  expect(spaceLinkJoinValidationSchema.parse(await joined.json())).toEqual({
    spaceId,
    access: role,
  });
};

// `POST /documents/move`; `spaceId` null takes the documents out.
const move = async (
  backend: Backend,
  owner: User,
  ids: string[],
  spaceId: string | null,
): Promise<number> =>
  (
    await call(backend, "POST", "/documents/move", owner.token, {
      ids,
      spaceId,
    })
  ).status;

const accessOf = async (
  backend: Backend,
  user: User,
  documentId: string,
): Promise<string | null> => {
  const response = await call(
    backend,
    "GET",
    `/documents/${documentId}`,
    user.token,
  );

  if (response.status === 404) return null;

  expect(response.status).toBe(200);

  return documentResponseValidationSchema.parse(await response.json()).access;
};

const listIds = async (
  backend: Backend,
  user: User,
  query: Record<string, string> = {},
  scope?: "trashed",
): Promise<{ body: string; ids: string[] }> => {
  const parameters = new URLSearchParams({ pageSize: "50", ...query });

  if (scope !== undefined) parameters.set("scope", scope);

  const response = await call(
    backend,
    "GET",
    `/documents?${parameters.toString()}`,
    user.token,
  );

  expect(response.status).toBe(200);

  const body = await response.text();

  return {
    body,
    ids: documentListResponseValidationSchema
      .parse(JSON.parse(body))
      .items.map((item) => item.id),
  };
};

// What a user who lost access can no longer reach: the document and
// everything under it.
const expectNoAccess = async (
  backend: Backend,
  user: User,
  documentId: string,
): Promise<void> => {
  for (const path of ["", "/versions", "/comments"]) {
    expect(
      (
        await call(
          backend,
          "GET",
          `/documents/${documentId}${path}`,
          user.token,
        )
      ).status,
    ).toBe(404);
  }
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
  const client = {
    access: ticket.access,
    acks: 0,
    closes: [] as number[],
    doc,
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

type Client = Awaited<ReturnType<typeof connect>>;

const typeAndWaitForAck = async (
  client: Client,
  text: string,
): Promise<void> => {
  const before = client.acks;

  append(client.doc, text);
  await waitFor(() => client.acks > before);
};

const waitForClose = async (client: Client, code: number): Promise<void> => {
  await waitFor(() => client.closes.includes(code));
};

const textOf = (client: Client): string => fragmentOf(client.doc).toString();

const removeMember = async (
  backend: Backend,
  owner: User,
  spaceId: string,
  user: User,
): Promise<number> =>
  (
    await call(
      backend,
      "DELETE",
      `/spaces/${spaceId}/members/${user.id}`,
      owner.token,
    )
  ).status;

const setMemberRole = async (
  backend: Backend,
  owner: User,
  spaceId: string,
  user: User,
  role: Role,
): Promise<number> =>
  (
    await call(
      backend,
      "PATCH",
      `/spaces/${spaceId}/members/${user.id}`,
      owner.token,
      { role },
    )
  ).status;

describe("spaces on a real backend process", () => {
  test("a member joins by the link, opens and edits a document of the space, and loses it when the document moves out", async () => {
    const backend = await startBackend();
    const owner = await signUp(backend, "Ada Owner");
    const member = await signUp(backend, "Eve Member");
    const stranger = await signUp(backend, "Sam Stranger");
    const documentId = await createDocument(
      backend,
      owner,
      contentWith("Space plan", uniqueWord()),
    );
    const spaceId = await createSpace(backend, owner);

    // Before the move the member has nothing; nor does anyone else.
    await joinSpace(backend, owner, spaceId, member, "editor");
    expect(await accessOf(backend, member, documentId)).toBeNull();

    // The member sees the space, with no members or emails.
    const spaces = await call(backend, "GET", "/spaces", member.token);
    const listed = spaceListValidationSchema.parse(await spaces.json());

    expect(listed.spaces.map((item) => [item.id, item.access])).toEqual([
      [spaceId, "editor"],
    ]);
    expect(JSON.stringify(listed)).not.toContain("@example.com");

    // Moving the document in gives the member its role at once.
    expect(await move(backend, owner, [documentId], spaceId)).toBe(204);
    expect(await accessOf(backend, member, documentId)).toBe("editor");
    expect(await accessOf(backend, stranger, documentId)).toBeNull();
    expect((await listIds(backend, member)).ids).toContain(documentId);

    // Both edit the document in its room.
    const first = await connect({ backend, documentId, user: owner });
    const second = await connect({ backend, documentId, user: member });
    const fromMember = uniqueWord();

    expect(second.access).toBe("editor");
    await typeAndWaitForAck(second, `Written by the member: ${fromMember}`);
    await waitFor(() => textOf(first).includes(fromMember));

    // Out of the space: the member's connection closes with 4403, and the
    // document, its history and its comments are 404.
    expect(await move(backend, owner, [documentId], null)).toBe(204);
    await waitForClose(second, 4403);
    await expectNoAccess(backend, member, documentId);
    expect((await listIds(backend, member)).ids).not.toContain(documentId);
    expect(first.closes).toEqual([]);
    expect(await accessOf(backend, owner, documentId)).toBe("owner");

    // What the member wrote stays in the document.
    await waitFor(
      async () =>
        (await listIds(backend, owner, { q: fromMember })).ids.length === 1,
    );
  });

  test("lowering the space role closes an editor's connection with 4000, and removing the member closes it with 4403", async () => {
    const backend = await startBackend();
    const owner = await signUp(backend, "Ada Owner");
    const member = await signUp(backend, "Eve Member");
    const documentId = await createDocument(
      backend,
      owner,
      contentWith("Roles", uniqueWord()),
    );
    const spaceId = await createSpace(backend, owner);

    await joinSpace(backend, owner, spaceId, member, "editor");
    expect(await move(backend, owner, [documentId], spaceId)).toBe(204);

    const editorClient = await connect({ backend, documentId, user: member });

    expect(editorClient.access).toBe("editor");
    expect(await setMemberRole(backend, owner, spaceId, member, "viewer")).toBe(
      200,
    );
    await waitForClose(editorClient, 4000);
    expect(await accessOf(backend, member, documentId)).toBe("viewer");

    // A viewer's new connection only reads.
    const viewerClient = await connect({ backend, documentId, user: member });

    expect(viewerClient.access).toBe("viewer");
    expect(await removeMember(backend, owner, spaceId, member)).toBe(204);
    await waitForClose(viewerClient, 4403);
    await expectNoAccess(backend, member, documentId);

    const sharing = spaceSharingValidationSchema.parse(
      await (
        await call(backend, "GET", `/spaces/${spaceId}/sharing`, owner.token)
      ).json(),
    );

    expect(sharing.members).toEqual([]);
  });

  test("two roles give the higher one: a direct editor stays an editor outside the space, a space editor outranks a direct viewer", async () => {
    const backend = await startBackend();
    const owner = await signUp(backend, "Ada Owner");
    const member = await signUp(backend, "Eve Member");
    const spaceId = await createSpace(backend, owner);
    const direct = await createDocument(
      backend,
      owner,
      contentWith("Direct editor", uniqueWord()),
    );
    const viaSpace = await createDocument(
      backend,
      owner,
      contentWith("Space editor", uniqueWord()),
    );

    // The space is a viewer's, the document's own link an editor's.
    await joinSpace(backend, owner, spaceId, member, "viewer");
    expect(await move(backend, owner, [direct], spaceId)).toBe(204);
    expect(await accessOf(backend, member, direct)).toBe("viewer");
    await share(backend, owner, direct, member, "editor");
    expect(await accessOf(backend, member, direct)).toBe("editor");

    // Removing the member from the space keeps the direct role; taking the
    // document out of the space does too.
    expect(await removeMember(backend, owner, spaceId, member)).toBe(204);
    expect(await accessOf(backend, member, direct)).toBe("editor");
    expect(await move(backend, owner, [direct], null)).toBe(204);
    expect(await accessOf(backend, member, direct)).toBe("editor");

    // A direct viewer in a space of editors is an editor; lowering the space
    // leaves the direct viewer role.
    await share(backend, owner, viaSpace, member, "viewer");
    await joinSpace(backend, owner, spaceId, member, "editor");
    expect(await move(backend, owner, [viaSpace], spaceId)).toBe(204);
    expect(await accessOf(backend, member, viaSpace)).toBe("editor");

    const client = await connect({
      backend,
      documentId: viaSpace,
      user: member,
    });

    expect(client.access).toBe("editor");
    expect(await setMemberRole(backend, owner, spaceId, member, "viewer")).toBe(
      200,
    );
    await waitForClose(client, 4000);
    expect(await accessOf(backend, member, viaSpace)).toBe("viewer");
    expect(await move(backend, owner, [viaSpace], null)).toBe(204);
    expect(await accessOf(backend, member, viaSpace)).toBe("viewer");
  });

  test("Trash hides a space document from the member, Restore keeps its place, purge removes it, and a space with a document cannot be deleted", async () => {
    const backend = await startBackend();
    const owner = await signUp(backend, "Ada Owner");
    const member = await signUp(backend, "Eve Member");
    const documentId = await createDocument(
      backend,
      owner,
      contentWith("Trash me", uniqueWord()),
    );
    const spaceId = await createSpace(backend, owner);

    await joinSpace(backend, owner, spaceId, member, "viewer");
    expect(await move(backend, owner, [documentId], spaceId)).toBe(204);
    expect(await accessOf(backend, member, documentId)).toBe("viewer");

    const trashed = await call(
      backend,
      "POST",
      "/documents/trash",
      owner.token,
      { ids: [documentId] },
    );

    expect(trashed.status).toBe(204);
    await expectNoAccess(backend, member, documentId);
    expect((await listIds(backend, member, { space: spaceId })).ids).toEqual(
      [],
    );
    expect((await listIds(backend, member, {}, "trashed")).ids).toEqual([]);

    // The owner reads it in Trash, and the space is not empty.
    expect((await listIds(backend, owner, {}, "trashed")).ids).toEqual([
      documentId,
    ]);

    const refused = await call(
      backend,
      "DELETE",
      `/spaces/${spaceId}`,
      owner.token,
    );

    expect(refused.status).toBe(409);
    expect(
      z.object({ code: z.string() }).parse(await refused.json()).code,
    ).toBe("space-not-empty");

    // Restore brings it back to the same place and the member's role with it.
    const restored = await call(
      backend,
      "POST",
      "/documents/restore",
      owner.token,
      { ids: [documentId] },
    );

    expect(restored.status).toBe(204);
    expect(await accessOf(backend, member, documentId)).toBe("viewer");
    expect((await listIds(backend, member, { space: spaceId })).ids).toEqual([
      documentId,
    ]);

    // Trash again, purge: the document is gone for everyone, the space can go.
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
    expect(await accessOf(backend, owner, documentId)).toBeNull();
    expect(await accessOf(backend, member, documentId)).toBeNull();

    const deleted = await call(
      backend,
      "DELETE",
      `/spaces/${spaceId}`,
      owner.token,
    );

    expect(deleted.status).toBe(204);
    expect(
      (await call(backend, "GET", `/documents?space=${spaceId}`, member.token))
        .status,
    ).toBe(404);
  });

  test("search with space finds words only in that space's documents, with no snippet of anything outside it", async () => {
    const backend = await startBackend();
    const owner = await signUp(backend, "Ada Owner");
    const member = await signUp(backend, "Eve Member");
    const stranger = await signUp(backend, "Sam Stranger");
    const inside = uniqueWord();
    const outside = uniqueWord();
    const inDocument = await createDocument(
      backend,
      owner,
      contentWith("Inside the space", inside),
    );
    const outDocument = await createDocument(
      backend,
      owner,
      contentWith(`Private ${uniqueWord()}`, outside),
    );
    const spaceId = await createSpace(backend, owner);

    await joinSpace(backend, owner, spaceId, member, "viewer");
    expect(await move(backend, owner, [inDocument], spaceId)).toBe(204);

    // The member finds the word of the space's document, in its space...
    const found = await listIds(backend, member, { q: inside, space: spaceId });

    expect(found.ids).toEqual([inDocument]);
    expect(found.body).toContain(inside);

    // ...never the owner's other document, with or without the space.
    for (const query of [
      { q: outside, space: spaceId },
      { q: outside },
      { q: "Private", space: spaceId },
    ]) {
      const hidden = await listIds(backend, member, query);

      expect(hidden.ids).toEqual([]);
      expect(hidden.body).not.toContain(outside);
      expect(hidden.body).not.toContain("Private");
    }

    // The owner's search in the space does not reach the outside either.
    expect(
      (await listIds(backend, owner, { q: outside, space: spaceId })).ids,
    ).toEqual([]);
    expect((await listIds(backend, owner, { q: outside })).ids).toEqual([
      outDocument,
    ]);

    // A stranger gets 404 for the space and nothing for the word.
    expect(
      (
        await call(
          backend,
          "GET",
          `/documents?space=${spaceId}&q=${inside}`,
          stranger.token,
        )
      ).status,
    ).toBe(404);
    expect((await listIds(backend, stranger, { q: inside })).ids).toEqual([]);

    // After the member is removed the word is gone for them too.
    expect(await removeMember(backend, owner, spaceId, member)).toBe(204);

    const after = await listIds(backend, member, { q: inside });

    expect(after.ids).toEqual([]);
    expect(after.body).not.toContain(inside);
  });
});
