import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  type AttachmentDto,
  attachmentValidationSchema,
  COLLABORATION_FRAGMENT_NAME,
  documentContentToYXmlFragment,
  documentContentValidationSchema,
  encodeCollaborationState,
  publishedDocumentValidationSchema,
} from "@shared/index";
import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { eq, inArray } from "drizzle-orm";
import { Hono } from "hono";
import * as Y from "yjs";
import { documentPublicationModel } from "./document-publication.model";
import { DocumentPublicationRepository } from "./document-publication.repository";
import { PublishedDocumentController } from "./published-document.controller";
import { PublishedDocumentService } from "./published-document.service";
import { ApiPath } from "~/libs/enums/enums";
import { database } from "~/libs/packages/database/database";
import { serverApp } from "~/libs/packages/server-application/server-application";
import { documentAttachmentModel } from "~/packages/document-attachments/document-attachment.model";
import { attachmentStorage } from "~/packages/document-attachments/document-attachments";
import { documentModel } from "~/packages/documents/document.model";
import { userModel } from "~/packages/users/user.model";

const NOT_FOUND_BODY = { message: "Page not found" };
const GUEST_ADDRESS = "x-driftless-client-address";

const createdUserIds: string[] = [];

type User = { email: string; id: string; token: string };

afterEach(async () => {
  const ids = createdUserIds.splice(0);

  if (ids.length > 0) {
    await database.client.delete(userModel).where(inArray(userModel.id, ids));
  }
});

const signUp = async (): Promise<User> => {
  const email = `published-${crypto.randomUUID()}@example.com`;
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

  return { email, id: body.user.id, token: body.session.token };
};

const authed = async (
  user: User,
  method: string,
  path: string,
  init: RequestInit = {},
): Promise<Response> =>
  await serverApp.app.request(path, {
    ...init,
    method,
    headers: {
      authorization: `Bearer ${user.token}`,
      "content-type": "application/json",
    },
  });

const stateOf = (): string => {
  const doc = new Y.Doc();

  documentContentToYXmlFragment(
    documentContentValidationSchema.parse({
      type: "doc",
      content: [
        {
          type: "heading",
          attrs: { level: 1 },
          content: [{ type: "text", text: "Public plan" }],
        },
        { type: "paragraph", content: [{ type: "text", text: "hello" }] },
      ],
    }),
    doc.getXmlFragment(COLLABORATION_FRAGMENT_NAME),
  );

  return encodeCollaborationState(Y.encodeStateAsUpdate(doc));
};

const text = (value: string): number[] =>
  [...value].map((character) => character.charCodeAt(0));

const png = (): Uint8Array => {
  const bytes = new Uint8Array(64);
  const view = new DataView(bytes.buffer);

  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  view.setUint32(8, 13);
  bytes.set(text("IHDR"), 12);
  view.setUint32(16, 4);
  view.setUint32(20, 3);
  bytes.set([1, 2, 3, 4], 40);

  return bytes;
};

const upload = async (
  owner: User,
  documentId: string,
  body: Uint8Array | string,
  name: string,
): Promise<AttachmentDto> => {
  const bytes =
    typeof body === "string" ? new TextEncoder().encode(body) : body;
  const response = await serverApp.app.request(
    `/documents/${documentId}/attachments`,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${owner.token}`,
        "content-length": String(bytes.byteLength),
        "content-type": "application/octet-stream",
        "x-attachment-name": encodeURIComponent(name),
      },
      body: bytes,
    },
  );

  expect(response.status).toBe(201);

  return attachmentValidationSchema.parse(await response.json());
};

type Published = {
  documentId: string;
  fileId: string;
  foreignId: string;
  notInSnapshotId: string;
  owner: User;
  pictureId: string;
  svgId: string;
  token: string;
};

const imageNode = (attachmentId: string) =>
  ({
    type: "image",
    attrs: { attachmentId, alt: "" },
  }) as const;

const createPublished = async (
  owner: User,
): Promise<{ documentId: string; token: string }> => {
  const created = await authed(owner, "POST", "/documents", {
    body: JSON.stringify({ state: stateOf() }),
  });
  const documentId = ((await created.json()) as { id: string }).id;
  const response = await authed(
    owner,
    "PUT",
    `/documents/${documentId}/publication`,
  );
  const { publication } = (await response.json()) as {
    publication: { token: string };
  };

  return { documentId, token: publication.token };
};

// A published document whose snapshot names a picture, a text file and an
// SVG, and a second picture of the same document it does not name; and a
// second published page with a picture of its own.
const setup = async (): Promise<Published> => {
  const owner = await signUp();
  const { documentId, token } = await createPublished(owner);
  const picture = await upload(owner, documentId, png(), "pic.png");
  const file = await upload(owner, documentId, "plain text", "note.txt");
  const svg = await upload(owner, documentId, "<svg><script/></svg>", "a.svg");
  const notInSnapshot = await upload(owner, documentId, png(), "other.png");

  await database.client
    .update(documentPublicationModel)
    .set({
      content: {
        type: "doc",
        content: [
          imageNode(picture.id),
          imageNode(file.id),
          imageNode(svg.id),
          { type: "paragraph" },
        ],
      },
    })
    .where(eq(documentPublicationModel.documentId, documentId));

  const other = await signUp();
  const otherPage = await createPublished(other);
  const foreign = await upload(other, otherPage.documentId, png(), "f.png");

  await database.client
    .update(documentPublicationModel)
    .set({ content: { type: "doc", content: [imageNode(foreign.id)] } })
    .where(eq(documentPublicationModel.documentId, otherPage.documentId));

  return {
    documentId,
    fileId: file.id,
    foreignId: foreign.id,
    notInSnapshotId: notInSnapshot.id,
    owner,
    pictureId: picture.id,
    svgId: svg.id,
    token,
  };
};

const guest = async (
  path: string,
  headers: Record<string, string> = {},
  app: Hono = serverApp.app,
): Promise<Response> => await app.request(`/published${path}`, { headers });

const headersOf = (response: Response): string =>
  JSON.stringify([...response.headers.entries()].sort());

const UNKNOWN_TOKEN = "A".repeat(43);

describe("published page (ADR-0029, decisions 4-7)", () => {
  test("a guest with no Authorization reads exactly the snapshot", async () => {
    const { owner, token } = await setup();
    const response = await guest(`/${token}`);
    const body = (await response.json()) as Record<string, unknown>;

    expect(response.status).toBe(200);
    expect(Object.keys(body).sort()).toEqual([
      "content",
      "publishedAt",
      "title",
      "updatedAt",
    ]);
    expect(publishedDocumentValidationSchema.safeParse(body).success).toBe(
      true,
    );
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-robots-tag")).toBe(
      "noindex, nofollow, noarchive",
    );
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");

    const wire = JSON.stringify(body) + JSON.stringify([...response.headers]);

    expect(wire).not.toContain(owner.id);
    expect(wire).not.toContain(owner.email);
    expect(wire).not.toContain("Ada Lovelace");
  });

  test("the answer carries no document id", async () => {
    const { documentId, token } = await setup();
    const wire = await (await guest(`/${token}`)).text();

    expect(wire).not.toContain(documentId);
  });

  test("every refusal is one identical 404", async () => {
    const trashed = await setup();
    const unpublished = await setup();
    const purged = await setup();
    const accountGone = await setup();
    const live = await setup();

    await authed(trashed.owner, "POST", "/documents/trash", {
      body: JSON.stringify({ ids: [trashed.documentId] }),
    });
    await authed(
      unpublished.owner,
      "DELETE",
      `/documents/${unpublished.documentId}/publication`,
    );
    await database.client
      .delete(documentModel)
      .where(eq(documentModel.id, purged.documentId));
    await database.client
      .delete(userModel)
      .where(eq(userModel.id, accountGone.owner.id));

    const cases: [string, Response][] = [
      ["unknown token", await guest(`/${UNKNOWN_TOKEN}`)],
      ["wrong shape", await guest("/short")],
      ["wrong characters", await guest(`/${"!".repeat(43)}`)],
      ["trashed", await guest(`/${trashed.token}`)],
      ["unpublished", await guest(`/${unpublished.token}`)],
      ["purged", await guest(`/${purged.token}`)],
      ["account deleted", await guest(`/${accountGone.token}`)],
      [
        "foreign attachment",
        await guest(`/${live.token}/attachments/${live.foreignId}`),
      ],
      [
        "attachment not in the snapshot",
        await guest(`/${live.token}/attachments/${live.notInSnapshotId}`),
      ],
      ["text file", await guest(`/${live.token}/attachments/${live.fileId}`)],
      ["svg", await guest(`/${live.token}/attachments/${live.svgId}`)],
      [
        "bad attachment id",
        await guest(`/${live.token}/attachments/not-a-uuid`),
      ],
      [
        "attachment of a trashed page",
        await guest(`/${trashed.token}/attachments/${trashed.pictureId}`),
      ],
    ];
    const reference = headersOf(cases[0]![1]);

    for (const [label, response] of cases) {
      expect([label, response.status]).toEqual([label, 404]);
      expect([label, await response.json()]).toEqual([label, NOT_FOUND_BODY]);
      expect([label, headersOf(response)]).toEqual([label, reference]);
    }
  });

  test("a token of the wrong shape never reaches the database", async () => {
    const repository = new DocumentPublicationRepository();
    const find = spyOn(repository, "findLiveByToken");
    const attachment = spyOn(repository, "findAttachment");
    const app = new Hono().route(
      ApiPath.PUBLISHED,
      new PublishedDocumentController({
        isEnabled: true,
        publishedDocumentService: new PublishedDocumentService({
          database,
          documentPublicationRepository: repository,
          storage: attachmentStorage,
        }),
      }).routes,
    );

    for (const path of [
      "/short",
      `/${"a".repeat(44)}`,
      "/%00",
      `/${UNKNOWN_TOKEN}/attachments/zzz`,
      `/short/attachments/${crypto.randomUUID()}`,
    ]) {
      expect((await guest(path, {}, app)).status).toBe(404);
    }

    expect(find).not.toHaveBeenCalled();
    expect(attachment).not.toHaveBeenCalled();
  });

  test("the switch off answers both routes the same 404", async () => {
    const fail = (): never => {
      throw new Error("must not run");
    };
    const app = new Hono().route(
      ApiPath.PUBLISHED,
      new PublishedDocumentController({
        isEnabled: false,
        publishedDocumentService: {
          getAttachment: fail,
          getPage: fail,
          read: fail,
        },
      }).routes,
    );
    const { token, pictureId } = await setup();
    const reference = await guest(`/${UNKNOWN_TOKEN}`);
    const responses = [
      await guest(`/${token}`, {}, app),
      await guest(`/${token}/attachments/${pictureId}`, {}, app),
    ];

    for (const response of responses) {
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual(NOT_FOUND_BODY);
      expect(headersOf(response)).toBe(headersOf(reference));
    }
  });
});

describe("published pictures (ADR-0029, decision 6)", () => {
  test("a picture of the snapshot is served with the guest headers", async () => {
    const { pictureId, token } = await setup();
    const response = await guest(`/${token}/attachments/${pictureId}`);
    const bytes = new Uint8Array(await response.arrayBuffer());

    expect(response.status).toBe(200);
    expect(Array.from(bytes)).toEqual(Array.from(png()));
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(response.headers.get("cache-control")).toBe("private, no-cache");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("content-security-policy")).toBe(
      "default-src 'none'; sandbox",
    );
    expect(response.headers.get("content-disposition")).toBe(
      "inline; filename*=UTF-8''pic.png",
    );
    expect(response.headers.get("x-robots-tag")).toBe(
      "noindex, nofollow, noarchive",
    );
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(response.headers.get("etag")).toMatch(/^"[\da-f]{64}"$/);
  });

  test("If-None-Match is a 304 only while the page is live", async () => {
    const { documentId, owner, pictureId, token } = await setup();
    const path = `/${token}/attachments/${pictureId}`;
    const etag = (await guest(path)).headers.get("etag") ?? "";
    const revalidated = await guest(path, { "if-none-match": etag });

    expect(revalidated.status).toBe(304);
    expect(await revalidated.text()).toBe("");
    expect(revalidated.headers.get("etag")).toBe(etag);
    expect(revalidated.headers.get("x-robots-tag")).toBe(
      "noindex, nofollow, noarchive",
    );

    await authed(owner, "DELETE", `/documents/${documentId}/publication`);

    const afterUnpublish = await guest(path, { "if-none-match": etag });

    expect(afterUnpublish.status).toBe(404);
    expect(await afterUnpublish.json()).toEqual(NOT_FOUND_BODY);
  });

  test("a file gone from the disk is the 404", async () => {
    const { pictureId, token } = await setup();
    const [row] = await database.client
      .select({ storageKey: documentAttachmentModel.storageKey })
      .from(documentAttachmentModel)
      .where(eq(documentAttachmentModel.id, pictureId));

    await attachmentStorage.delete(row!.storageKey);

    const response = await guest(`/${token}/attachments/${pictureId}`);

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual(NOT_FOUND_BODY);
  });
});

describe("limits (ADR-0029, decision 8)", () => {
  const publication = {
    content: { type: "doc", content: [{ type: "paragraph" }] },
    documentId: crypto.randomUUID(),
    publishedAt: new Date(0),
    title: "T",
    updatedAt: new Date(0),
  } as never;
  const build = (clock: { now: number }): Hono => {
    const repository = new DocumentPublicationRepository();

    spyOn(repository, "findLiveByToken").mockResolvedValue(publication);
    spyOn(repository, "findAttachment").mockResolvedValue(null);

    return new Hono().route(
      ApiPath.PUBLISHED,
      new PublishedDocumentController({
        isEnabled: true,
        publishedDocumentService: new PublishedDocumentService({
          database,
          documentPublicationRepository: repository,
          now: () => clock.now,
          storage: attachmentStorage,
        }),
      }).routes,
    );
  };

  test("the 61st page and the 301st picture of one address are 429", async () => {
    const app = build({ now: 1_000_000 });
    const headers = { [GUEST_ADDRESS]: "203.0.113.7" };
    const token = "B".repeat(43);

    for (let index = 0; index < 60; index += 1) {
      expect((await guest(`/${token}`, headers, app)).status).toBe(200);
    }

    const refused = await guest(`/${token}`, headers, app);

    expect(refused.status).toBe(429);
    expect(refused.headers.get("retry-after")).toBe("1");
    expect(
      (await guest(`/${token}`, { [GUEST_ADDRESS]: "203.0.113.8" }, app))
        .status,
    ).toBe(200);

    // The pictures have a bucket of their own: 300 refusals of the lookup
    // (a 404) are not yet a 429.
    const path = `/${token}/attachments/${crypto.randomUUID()}`;

    for (let index = 0; index < 300; index += 1) {
      expect((await guest(path, headers, app)).status).toBe(404);
    }

    expect((await guest(path, headers, app)).status).toBe(429);
  });

  test("601 requests for one token from many addresses all pass, one warning", async () => {
    const warn = spyOn(console, "warn").mockImplementation(() => undefined);
    const app = build({ now: 2_000_000 });
    const token = "C".repeat(43);

    try {
      for (let index = 0; index < 601; index += 1) {
        const response = await guest(
          `/${token}`,
          { [GUEST_ADDRESS]: `198.51.100.${index}` },
          app,
        );

        expect(response.status).toBe(200);
      }

      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0]?.[0])).not.toContain(token);
    } finally {
      warn.mockRestore();
    }
  });

  test("the process bucket only warns, once a window", async () => {
    const warn = spyOn(console, "warn").mockImplementation(() => undefined);
    const app = build({ now: 3_000_000 });

    try {
      for (let index = 0; index < 3010; index += 1) {
        const token = String(index).padStart(5, "0").padEnd(43, "D");
        const response = await guest(
          `/${token}`,
          { [GUEST_ADDRESS]: `10.1.${Math.floor(index / 200)}.${index % 200}` },
          app,
        );

        expect(response.status).toBe(200);
      }

      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0]?.[0])).not.toMatch(/D{10}/);
    } finally {
      warn.mockRestore();
    }
  });

  test("nothing a guest asks reaches a log", async () => {
    const calls: string[] = [];
    const spies = (["log", "warn", "error", "info"] as const).map((name) =>
      spyOn(console, name).mockImplementation((...parts: unknown[]) => {
        calls.push(parts.map(String).join(" "));
      }),
    );

    try {
      const { pictureId, token } = await setup();

      await guest(`/${token}`, { [GUEST_ADDRESS]: "192.0.2.55" });
      await guest(`/${token}/attachments/${pictureId}`);
      await guest(`/${UNKNOWN_TOKEN}`);

      const logged = calls.join("\n");

      expect(logged).not.toContain(token);
      expect(logged).not.toContain("192.0.2.55");
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });
});

describe("module boundary (ADR-0029, decision 10)", () => {
  test("the guest code imports no comments, history, rooms, sessions or avatars", async () => {
    const forbidden =
      /from\s+"[^"]*(document-comments|document-versions|collaboration|sessions|user-avatars)[^"]*"/u;

    for (const file of [
      "published-document.controller.ts",
      "published-document.service.ts",
    ]) {
      const source = await readFile(join(import.meta.dir, file), "utf8");

      expect([file, forbidden.test(source)]).toEqual([file, false]);
    }
  });
});
