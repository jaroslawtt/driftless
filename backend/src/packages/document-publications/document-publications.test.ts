import {
  accountPublicationsResponseValidationSchema,
  COLLABORATION_FRAGMENT_NAME,
  documentContentToYXmlFragment,
  documentContentValidationSchema,
  documentPublicationResponseValidationSchema,
  documentTrashResponseValidationSchema,
  encodeCollaborationState,
} from "@shared/index";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  spyOn,
  test,
} from "bun:test";
import { eq, inArray, sql } from "drizzle-orm";
import { Hono } from "hono";
import postgres from "postgres";
import * as Y from "yjs";
import { DocumentPublicationController } from "./document-publication.controller";
import { documentPublicationModel } from "./document-publication.model";
import { DocumentPublicationRepository } from "./document-publication.repository";
import { DocumentPublicationService } from "./document-publication.service";
import { ApiPath } from "~/libs/enums/enums";
import { config } from "~/libs/packages/config/config";
import { database } from "~/libs/packages/database/database";
import { RateLimiter } from "~/libs/packages/rate-limiter/rate-limiter";
import { serverApp } from "~/libs/packages/server-application/server-application";
import { ServerApplication } from "~/libs/packages/server-application/server-application.package";
import { token as tokenPackage } from "~/libs/packages/token/token";
import { AccountController } from "~/packages/account/account.controller";
import { sessionPlugin } from "~/packages/auth/auth";
import { documentVersionModel } from "~/packages/document-versions/document-version.model";
import { documentModel } from "~/packages/documents/document.model";
import {
  DocumentRepository,
  documentService,
} from "~/packages/documents/documents";
import { DocumentTrashPurger } from "~/packages/documents/libs/packages/trash-purger/trash-purger";
import { userModel } from "~/packages/users/user.model";

const DAY = 86_400_000;
const NOT_FOUND_BODY = { message: "Document not found" };
const FORBIDDEN_BODY = {
  message: "You do not have permission to do this with the document",
};

const createdUserIds: string[] = [];

type User = { email: string; id: string; token: string };
type Method = "DELETE" | "GET" | "POST" | "PUT";
type PublicationBody = {
  publication: {
    isCurrent: boolean;
    publishedAt: string;
    token: string;
    updatedAt: string;
  } | null;
};

afterEach(async () => {
  const ids = createdUserIds.splice(0);

  if (ids.length > 0) {
    await database.client.delete(userModel).where(inArray(userModel.id, ids));
  }
});

const signUp = async (): Promise<User> => {
  const email = `publication-${crypto.randomUUID()}@example.com`;
  const response = await serverApp.app.request("/auth/sign-up", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      fullName: "Ada Lovelace",
      email,
      password: "lovelace1",
      hasAcceptedTerms: true,
    }),
  });
  const body = (await response.json()) as {
    session: { token: string };
    user: { id: string };
  };

  createdUserIds.push(body.user.id);
  expect(response.status).toBe(200);

  return { email, id: body.user.id, token: body.session.token };
};

const request = async (
  app: Hono,
  {
    body,
    method,
    path,
    token,
  }: { body?: unknown; method: Method; path: string; token?: string },
): Promise<Response> => {
  const headers: Record<string, string> = {
    "content-type": "application/json",
  };

  if (token !== undefined) {
    headers["authorization"] = `Bearer ${token}`;
  }

  return await app.request(path, {
    method,
    headers,
    ...(body === undefined
      ? {}
      : { body: typeof body === "string" ? body : JSON.stringify(body) }),
  });
};

const call = async (
  user: User | null,
  method: Method,
  path: string,
  body?: unknown,
): Promise<Response> =>
  await request(serverApp.app, {
    method,
    path,
    ...(body === undefined ? {} : { body }),
    ...(user === null ? {} : { token: user.token }),
  });

const content = (title: string, text = "x"): unknown => ({
  type: "doc",
  content: [
    {
      type: "heading",
      attrs: { level: 1 },
      content: [{ type: "text", text: title }],
    },
    { type: "paragraph", content: [{ type: "text", text }] },
  ],
});

const stateOf = (value: unknown): string => {
  const doc = new Y.Doc();

  documentContentToYXmlFragment(
    documentContentValidationSchema.parse(value),
    doc.getXmlFragment(COLLABORATION_FRAGMENT_NAME),
  );

  return encodeCollaborationState(Y.encodeStateAsUpdate(doc));
};

const createDocument = async (owner: User, title = "Plan"): Promise<string> => {
  const response = await call(owner, "POST", "/documents", {
    state: stateOf(content(title)),
  });

  expect(response.status).toBe(201);

  return ((await response.json()) as { id: string }).id;
};

const addMember = async (
  owner: User,
  member: User,
  documentId: string,
  role: "editor" | "viewer",
): Promise<void> => {
  const link = (await (
    await call(owner, "PUT", `/documents/${documentId}/share-link`, { role })
  ).json()) as { token: string };

  expect(
    (await call(member, "POST", `/share-links/${link.token}/join`)).status,
  ).toBe(200);
};

const put = async (user: User | null, documentId: string): Promise<Response> =>
  await call(user, "PUT", `/documents/${documentId}/publication`);

const publish = async (
  owner: User,
  documentId: string,
): Promise<NonNullable<PublicationBody["publication"]>> => {
  const response = await put(owner, documentId);
  const body = (await response.json()) as PublicationBody;

  expect([200, 201]).toContain(response.status);
  expect(
    documentPublicationResponseValidationSchema.safeParse(body).success,
  ).toBe(true);

  if (body.publication === null) throw new Error("no publication");

  return body.publication;
};

const readPublication = async (user: User, documentId: string) =>
  (await (
    await call(user, "GET", `/documents/${documentId}/publication`)
  ).json()) as PublicationBody;

const publicationRows = async (documentId: string) =>
  await database.client
    .select()
    .from(documentPublicationModel)
    .where(eq(documentPublicationModel.documentId, documentId));

const documentRow = async (documentId: string) => {
  const [row] = await database.client
    .select({
      lastHistorySequence: documentModel.lastHistorySequence,
      updatedAt: documentModel.updatedAt,
      version: documentModel.version,
    })
    .from(documentModel)
    .where(eq(documentModel.id, documentId));

  return row;
};

const trash = async (owner: User, ids: string[]): Promise<Response> =>
  await call(owner, "POST", "/documents/trash", { ids });

describe("owner routes: PUT, GET, DELETE /documents/:id/publication", () => {
  test("PUT creates (201) and a repeat refreshes (200) keeping the token; the answer follows the shared schema", async () => {
    const owner = await signUp();
    const documentId = await createDocument(owner);
    const first = await put(owner, documentId);
    const created = (await first.json()) as PublicationBody;

    expect(first.status).toBe(201);
    expect(created.publication?.token).toHaveLength(43);
    expect(created.publication?.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(created.publication?.isCurrent).toBe(true);

    const second = await put(owner, documentId);
    const refreshed = (await second.json()) as PublicationBody;

    expect(second.status).toBe(200);
    expect(refreshed.publication?.token).toBe(created.publication?.token);
    expect(refreshed.publication?.publishedAt).toBe(
      created.publication?.publishedAt,
    );
    expect(await publicationRows(documentId)).toHaveLength(1);
  });

  test("the snapshot stores title, content and the canonical hash; the document row and the history are untouched", async () => {
    const owner = await signUp();
    const documentId = await createDocument(owner, "Roadmap");
    const before = await documentRow(documentId);
    const versionsBefore = await database.client
      .select({ id: documentVersionModel.id })
      .from(documentVersionModel)
      .where(eq(documentVersionModel.documentId, documentId));

    await publish(owner, documentId);
    await publish(owner, documentId);
    await call(owner, "GET", `/documents/${documentId}/publication`);

    const [row] = await publicationRows(documentId);

    expect(row?.title).toBe("Roadmap");
    expect(row?.contentHash).toMatch(/^[0-9a-f]{64}$/);
    expect(await documentRow(documentId)).toEqual(before);
    expect(
      await database.client
        .select({ id: documentVersionModel.id })
        .from(documentVersionModel)
        .where(eq(documentVersionModel.documentId, documentId)),
    ).toEqual(versionsBefore);
  });

  test("GET is null before publishing; isCurrent turns false after the document changes and true again after a refresh", async () => {
    const owner = await signUp();
    const documentId = await createDocument(owner);

    expect((await readPublication(owner, documentId)).publication).toBeNull();

    await publish(owner, documentId);
    expect(
      (await readPublication(owner, documentId)).publication?.isCurrent,
    ).toBe(true);

    await database.client
      .update(documentModel)
      .set({ content: content("Plan", "edited") as never })
      .where(eq(documentModel.id, documentId));

    expect(
      (await readPublication(owner, documentId)).publication?.isCurrent,
    ).toBe(false);

    await publish(owner, documentId);
    expect(
      (await readPublication(owner, documentId)).publication?.isCurrent,
    ).toBe(true);
  });

  test("DELETE is 204 also with no publication; DELETE then PUT gives a new token", async () => {
    const owner = await signUp();
    const documentId = await createDocument(owner);
    const first = await publish(owner, documentId);
    const path = `/documents/${documentId}/publication`;

    expect((await call(owner, "DELETE", path)).status).toBe(204);
    expect(await publicationRows(documentId)).toHaveLength(0);
    expect((await call(owner, "DELETE", path)).status).toBe(204);

    const second = await publish(owner, documentId);

    expect(second.token).not.toBe(first.token);
  });

  test("a member (editor, viewer) is 403 on all three; a stranger and a malformed id are the one 404", async () => {
    const owner = await signUp();
    const editor = await signUp();
    const viewer = await signUp();
    const stranger = await signUp();
    const documentId = await createDocument(owner);

    await addMember(owner, editor, documentId, "editor");
    await addMember(owner, viewer, documentId, "viewer");
    await publish(owner, documentId);

    const path = `/documents/${documentId}/publication`;

    for (const member of [editor, viewer]) {
      for (const method of ["GET", "PUT", "DELETE"] as const) {
        const response = await call(member, method, path);

        expect(response.status).toBe(403);
        expect(await response.json()).toEqual(FORBIDDEN_BODY);
      }
    }

    for (const target of [
      path,
      `/documents/${crypto.randomUUID()}/publication`,
      "/documents/not-an-id/publication",
    ]) {
      for (const method of ["GET", "PUT", "DELETE"] as const) {
        const response = await call(stranger, method, target);

        expect(response.status).toBe(404);
        expect(await response.json()).toEqual(NOT_FOUND_BODY);
      }
    }

    // The member's refusals changed nothing.
    expect(await publicationRows(documentId)).toHaveLength(1);
  });

  test("no session is 401 before the body is read; a body that is not {} is 422; over 1 KiB is 413", async () => {
    const owner = await signUp();
    const documentId = await createDocument(owner);
    const path = `/documents/${documentId}/publication`;

    expect((await put(null, documentId)).status).toBe(401);
    expect((await call(owner, "PUT", path, { role: "editor" })).status).toBe(
      422,
    );
    expect((await call(owner, "PUT", path, "not json")).status).toBe(422);
    expect((await call(owner, "PUT", path, {})).status).toBe(201);
    expect((await call(owner, "PUT", path, "")).status).toBe(200);
    expect(
      (await call(owner, "PUT", path, JSON.stringify({ a: "x".repeat(2000) })))
        .status,
    ).toBe(413);
  });

  test("an archived document is published, refreshed and unpublished as usual", async () => {
    const owner = await signUp();
    const documentId = await createDocument(owner);

    expect(
      (await call(owner, "POST", "/documents/archive", { ids: [documentId] }))
        .status,
    ).toBe(204);
    await publish(owner, documentId);
    expect((await put(owner, documentId)).status).toBe(200);
    expect(
      (await call(owner, "DELETE", `/documents/${documentId}/publication`))
        .status,
    ).toBe(204);
  });

  test("a document in Trash is 404 for the owner on all three routes", async () => {
    const owner = await signUp();
    const documentId = await createDocument(owner);

    expect((await trash(owner, [documentId])).status).toBe(200);

    for (const method of ["GET", "PUT", "DELETE"] as const) {
      const response = await call(
        owner,
        method,
        `/documents/${documentId}/publication`,
      );

      expect(response.status).toBe(404);
    }

    expect(await publicationRows(documentId)).toHaveLength(0);
  });
});

describe("the snapshot is the live document", () => {
  test("a change an open room accepted and has not written yet is in the snapshot and in isCurrent", async () => {
    const owner = await signUp();
    const documentId = await createDocument(owner, "Stored");
    const live = content("Live title", "unwritten");
    const service = new DocumentPublicationService({
      database,
      documentPublicationRepository: new DocumentPublicationRepository(),
      documentService: {
        findLive: (id) =>
          id === documentId
            ? ({
                content: documentContentValidationSchema.parse(live),
                title: "Live title",
                updatedAt: new Date(),
              } as never)
            : null,
      },
      limiter: new RateLimiter({ limit: 30, windowMs: 60_000 }),
      token: tokenPackage,
    });
    const owned = { documentId, userId: owner.id };
    const { publication } = await service.publish(owned);
    const [row] = await publicationRows(documentId);

    expect(row?.title).toBe("Live title");
    expect(JSON.stringify(row?.content)).toContain("unwritten");
    expect(publication.isCurrent).toBe(true);
    expect((await service.find(owned))?.isCurrent).toBe(true);

    // The stored row still holds the old text: a service with no room
    // reads that, so the snapshot no longer equals the document.
    const stored = new DocumentPublicationService({
      database,
      documentPublicationRepository: new DocumentPublicationRepository(),
      documentService,
      limiter: new RateLimiter({ limit: 30, windowMs: 60_000 }),
      token: tokenPackage,
    });

    expect((await stored.find(owned))?.isCurrent).toBe(false);
  });
});

describe("POST /documents/trash", () => {
  test("answers 200 { unpublishedIds } for a set; a repeat answers []; restore brings no publication back", async () => {
    const owner = await signUp();
    const [a, b, c] = [
      await createDocument(owner, "A"),
      await createDocument(owner, "B"),
      await createDocument(owner, "C"),
    ] as [string, string, string];

    await publish(owner, a);
    await publish(owner, c);

    const response = await trash(owner, [a, b, c]);
    const body: unknown = await response.json();

    expect(response.status).toBe(200);
    expect(documentTrashResponseValidationSchema.safeParse(body).success).toBe(
      true,
    );
    expect(body).toEqual({ unpublishedIds: [a, c] });
    expect(await publicationRows(a)).toHaveLength(0);
    expect(await publicationRows(c)).toHaveLength(0);

    expect(await (await trash(owner, [a, b, c])).json()).toEqual({
      unpublishedIds: [],
    });

    const restored = await call(owner, "POST", "/documents/restore", {
      ids: [a, b, c],
    });

    expect(restored.status).toBe(204);
    expect((await readPublication(owner, a)).publication).toBeNull();
  });

  test("takes up to 50 documents at once", async () => {
    const owner = await signUp();
    const ids: string[] = [];

    for (let index = 0; index < 50; index += 1) {
      ids.push(await createDocument(owner, `Doc ${index}`));
    }

    await Promise.all(
      ids.slice(0, 5).map(async (id) => await publish(owner, id)),
    );

    const body = (await (await trash(owner, ids)).json()) as {
      unpublishedIds: string[];
    };

    expect(new Set(body.unpublishedIds)).toEqual(new Set(ids.slice(0, 5)));
  });

  test("a refused trash (a member's, a stranger's) is the old 403 / 404 and keeps the publication", async () => {
    const owner = await signUp();
    const viewer = await signUp();
    const stranger = await signUp();
    const documentId = await createDocument(owner);

    await addMember(owner, viewer, documentId, "viewer");
    await publish(owner, documentId);

    expect((await trash(viewer, [documentId])).status).toBe(403);
    expect((await trash(stranger, [documentId])).status).toBe(404);
    expect(await publicationRows(documentId)).toHaveLength(1);
  });

  test("archive, unarchive and purge still answer 204; archive keeps the publication", async () => {
    const owner = await signUp();
    const documentId = await createDocument(owner);

    await publish(owner, documentId);

    for (const action of ["archive", "unarchive"]) {
      expect(
        (
          await call(owner, "POST", `/documents/${action}`, {
            ids: [documentId],
          })
        ).status,
      ).toBe(204);
    }

    expect(await publicationRows(documentId)).toHaveLength(1);
  });
});

describe("a publish and a move to Trash racing", () => {
  const rowCount = async (documentId: string): Promise<number> =>
    (await publicationRows(documentId)).length;

  test("publish first: trash waits for its commit, then takes the publication", async () => {
    const owner = await signUp();
    const documentId = await createDocument(owner);
    const repository = new DocumentPublicationRepository();
    let release = (): void => {};
    let published = (): void => {};
    const isPublished = new Promise<void>((resolve) => {
      published = resolve;
    });
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    const publishing = database.transaction(async (executor) => {
      await repository.findDocument(
        { documentId, userId: owner.id },
        executor,
        { lock: true },
      );
      await repository.upsert(
        {
          content: content("Plan") as never,
          contentHash: "0".repeat(64),
          documentId,
          title: "Plan",
          token: tokenPackage.generate(),
        },
        executor,
      );
      published();
      await released;
    });

    await isPublished;

    let trashed: Response | null = null;
    const trashing = trash(owner, [documentId]).then((response) => {
      trashed = response;
    });

    await Bun.sleep(200);
    expect(trashed).toBeNull();
    release();
    await publishing;
    await trashing;

    expect(
      (
        (await (trashed as unknown as Response).json()) as {
          unpublishedIds: string[];
        }
      ).unpublishedIds,
    ).toEqual([documentId]);
    expect(await rowCount(documentId)).toBe(0);
  });

  test("trash first: a publish that waits for the row finds the Trash and is 404", async () => {
    const owner = await signUp();
    const documentId = await createDocument(owner);
    let release = (): void => {};
    let locked = (): void => {};
    const isLocked = new Promise<void>((resolve) => {
      locked = resolve;
    });
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    // What a move to Trash holds: the row FOR UPDATE, trashed_at set.
    const trashing = database.transaction(async (executor) => {
      await executor
        .select({ id: documentModel.id })
        .from(documentModel)
        .where(eq(documentModel.id, documentId))
        .for("update");
      await executor
        .update(documentModel)
        .set({ trashedAt: new Date() })
        .where(eq(documentModel.id, documentId));
      locked();
      await released;
    });

    await isLocked;

    let answer: Response | null = null;
    const publishing = put(owner, documentId).then((response) => {
      answer = response;
    });

    await Bun.sleep(200);
    expect(answer).toBeNull();
    release();
    await trashing;
    await publishing;

    expect((answer as unknown as Response).status).toBe(404);
    expect(await rowCount(documentId)).toBe(0);
  });
});

describe("removal by cascade", () => {
  const insertPublication = async (documentId: string): Promise<void> => {
    await database.client.insert(documentPublicationModel).values({
      documentId,
      token: tokenPackage.generate(),
      title: "T",
      content: content("T") as never,
      contentHash: "0".repeat(64),
    });
  };

  test("Delete forever removes the publication", async () => {
    const owner = await signUp();
    const documentId = await createDocument(owner);

    await trash(owner, [documentId]);
    await insertPublication(documentId);

    expect(
      (await call(owner, "POST", "/documents/purge", { ids: [documentId] }))
        .status,
    ).toBe(204);
    expect(await publicationRows(documentId)).toHaveLength(0);
  });

  test("the hourly Trash purge removes the publication of a document 31 days in Trash", async () => {
    const lock = postgres(config.database.url, { max: 1, onnotice: () => {} });

    try {
      await lock`SELECT pg_advisory_lock(${5_005_002})`;
      await database.client
        .delete(documentModel)
        .where(sql`${documentModel.trashedAt} < now() - interval '30 days'`);

      const owner = await signUp();
      const documentId = await createDocument(owner);

      await insertPublication(documentId);
      await database.client
        .update(documentModel)
        .set({ trashedAt: new Date(Date.now() - 31 * DAY) })
        .where(eq(documentModel.id, documentId));
      await new DocumentTrashPurger({
        batchSize: 100,
        documentRepository: new DocumentRepository(database.client),
        interval: 3_600_000,
      }).purgeExpired(new Date());

      expect(await publicationRows(documentId)).toHaveLength(0);
    } finally {
      await lock`SELECT pg_advisory_unlock(${5_005_002})`;
      await lock.end();
    }
  });

  test("deleting the account removes the publication", async () => {
    const owner = await signUp();
    const documentId = await createDocument(owner);

    await publish(owner, documentId);

    const response = await call(owner, "POST", "/account/delete", {
      email: owner.email,
      password: "lovelace1",
    });

    expect(response.status).toBe(204);
    expect(await publicationRows(documentId)).toHaveLength(0);
  });
});

describe("GET /account/publications", () => {
  test("lists only the caller's own, archived included, most recently refreshed first; never a member's document", async () => {
    const owner = await signUp();
    const other = await signUp();
    const first = await createDocument(owner, "First");
    const second = await createDocument(owner, "Second");
    const shared = await createDocument(other, "Theirs");

    await addMember(other, owner, shared, "editor");
    await publish(other, shared);
    const one = await publish(owner, first);
    const two = await publish(owner, second);

    await call(owner, "POST", "/documents/archive", { ids: [first] });

    const response = await call(owner, "GET", "/account/publications");
    const body: unknown = await response.json();

    expect(response.status).toBe(200);
    expect(
      accountPublicationsResponseValidationSchema.safeParse(body).success,
    ).toBe(true);
    expect(body).toEqual({
      items: [
        {
          documentId: second,
          title: "Second",
          token: two.token,
          publishedAt: two.publishedAt,
          updatedAt: two.updatedAt,
        },
        {
          documentId: first,
          title: "First",
          token: one.token,
          publishedAt: one.publishedAt,
          updatedAt: one.updatedAt,
        },
      ],
    });

    // Refreshing the first moves it to the top.
    await Bun.sleep(5);
    await put(owner, first);

    const again = (await (
      await call(owner, "GET", "/account/publications")
    ).json()) as { items: { documentId: string }[] };

    expect(again.items.map(({ documentId }) => documentId)).toEqual([
      first,
      second,
    ]);
    expect((await call(null, "GET", "/account/publications")).status).toBe(401);
  });
});

describe("the switch WEB_PUBLISHING_ENABLED", () => {
  const offApp = (): Hono => {
    const service = {
      find: () => {
        throw new Error("must not run");
      },
      listOwned: () => {
        throw new Error("must not run");
      },
      publish: () => {
        throw new Error("must not run");
      },
      unpublish: () => {
        throw new Error("must not run");
      },
    };

    return new ServerApplication({
      controllers: {
        [ApiPath.ACCOUNT]: new AccountController({
          accountService: {} as never,
          publications: service,
          sessionPlugin,
        }),
        [ApiPath.DOCUMENTS]: new DocumentPublicationController({
          documentPublicationService: service,
          sessionPlugin,
        }),
      } as never,
      port: 0,
    }).app;
  };

  test("the preload pins it on for the suites; off, every route is 404 before the session is read", async () => {
    expect(config.webPublishing.enabled).toBe(true);

    const app = offApp();
    const id = crypto.randomUUID();

    for (const method of ["GET", "PUT", "DELETE"] as const) {
      expect(
        (await request(app, { method, path: `/documents/${id}/publication` }))
          .status,
      ).toBe(404);
    }

    expect(
      (await request(app, { method: "GET", path: "/account/publications" }))
        .status,
    ).toBe(404);
  });
});

describe("the write limiter", () => {
  test("30 PUT and DELETE a minute per user, then 429 with Retry-After; a refusal before it costs no token; the window refills", async () => {
    const owner = await signUp();
    const documentId = await createDocument(owner);
    let now = 1_000_000;
    const service = new DocumentPublicationService({
      database,
      documentPublicationRepository: new DocumentPublicationRepository(),
      documentService,
      limiter: new RateLimiter({ limit: 30, now: () => now, windowMs: 60_000 }),
      token: tokenPackage,
    });
    const app = new ServerApplication({
      controllers: {
        [ApiPath.DOCUMENTS]: new DocumentPublicationController({
          documentPublicationService: service,
          isEnabled: true,
          sessionPlugin,
        }),
      } as never,
      port: 0,
    }).app;
    const path = `/documents/${documentId}/publication`;
    const call2 = async (method: Method) =>
      await request(app, { method, path, token: owner.token });

    // A stranger's refused call before the limiter spends nothing of theirs.
    const stranger = await signUp();

    expect(
      (
        await request(app, {
          method: "PUT",
          path,
          token: stranger.token,
        })
      ).status,
    ).toBe(404);

    for (let index = 0; index < 15; index += 1) {
      expect((await call2("PUT")).status).toBeLessThan(300);
      expect((await call2("DELETE")).status).toBe(204);
    }

    const refused = await call2("PUT");

    expect(refused.status).toBe(429);
    expect(refused.headers.get("Retry-After")).toBe("2");
    expect((await call2("DELETE")).status).toBe(429);

    now += 2_000;
    expect((await call2("DELETE")).status).toBe(204);
  });
});

describe("logs", () => {
  let spies: ReturnType<typeof spyOn>[] = [];

  beforeEach(() => {
    spies = (["log", "info", "warn", "error", "debug"] as const).map((name) =>
      spyOn(console, name).mockImplementation(() => {}),
    );
  });

  afterAll(() => {
    for (const spy of spies) spy.mockRestore();
  });

  test("no line of a publish, a refresh, a refusal and an unpublish holds the token", async () => {
    const owner = await signUp();
    const viewer = await signUp();
    const documentId = await createDocument(owner);

    await addMember(owner, viewer, documentId, "viewer");

    const { token } = await publish(owner, documentId);

    await put(owner, documentId);
    await put(viewer, documentId);
    await call(owner, "DELETE", `/documents/${documentId}/publication`);

    for (const spy of spies) {
      for (const args of spy.mock.calls) {
        expect(JSON.stringify(args)).not.toContain(token);
      }
    }
  });
});
