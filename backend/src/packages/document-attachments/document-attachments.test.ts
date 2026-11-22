import { readdir } from "node:fs/promises";
import { join } from "node:path";
import {
  AttachmentLimit,
  type AttachmentDto,
  attachmentListValidationSchema,
  attachmentValidationSchema,
  COLLABORATION_FRAGMENT_NAME,
  documentContentToYXmlFragment,
  documentResponseValidationSchema,
  encodeCollaborationState,
} from "@shared/index";
import { afterEach, describe, expect, test } from "bun:test";
import { eq, inArray } from "drizzle-orm";
import * as Y from "yjs";
import { z } from "zod";
import { documentAttachmentModel } from "./document-attachment.model";
import { attachmentStorage } from "./document-attachments";
import { config } from "~/libs/packages/config/config";
import { database } from "~/libs/packages/database/database";
import { serverApp } from "~/libs/packages/server-application/server-application";
import { documentMemberModel } from "~/packages/document-sharing/document-member.model";
import { DocumentSharingRepository } from "~/packages/document-sharing/document-sharing.repository";
import { userModel } from "~/packages/users/user.model";

const ids: string[] = [];

afterEach(async () => {
  if (ids.length > 0) {
    // Documents, and with them the rows, go by cascade; the files of the
    // rows stay in the run's own directory, removed by the preload.
    await database.client
      .delete(userModel)
      .where(inArray(userModel.id, ids.splice(0)));
  }
});

type Actor = { id: string; token: string };

const signUp = async (): Promise<Actor> => {
  const response = await serverApp.app.request("/auth/sign-up", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      fullName: "Attachment Tester",
      email: `attachments-${crypto.randomUUID()}@example.com`,
      password: "lovelace1",
      hasAcceptedTerms: true,
    }),
  });

  expect(response.status).toBe(200);

  const body = z
    .object({
      user: z.object({ id: z.guid() }),
      session: z.object({ token: z.string() }),
    })
    .parse(await response.json());

  ids.push(body.user.id);

  return { id: body.user.id, token: body.session.token };
};

const json = async (
  actor: Actor,
  path: string,
  options: { method?: string; body?: unknown } = {},
): Promise<Response> =>
  await serverApp.app.request(path, {
    method: options.method ?? "GET",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${actor.token}`,
    },
    ...(options.body === undefined
      ? {}
      : { body: JSON.stringify(options.body) }),
  });

const state = (): string => {
  const doc = new Y.Doc();

  documentContentToYXmlFragment(
    {
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "hi" }] }],
    },
    doc.getXmlFragment(COLLABORATION_FRAGMENT_NAME),
  );

  return encodeCollaborationState(Y.encodeStateAsUpdate(doc));
};

const createDocument = async (owner: Actor): Promise<string> => {
  const response = await json(owner, "/documents", {
    method: "POST",
    body: { state: state() },
  });

  expect(response.status).toBe(201);

  return documentResponseValidationSchema.parse(await response.json()).id;
};

const share = async (
  documentId: string,
  member: Actor,
  role: "editor" | "viewer",
): Promise<void> => {
  const repository = new DocumentSharingRepository(database.client);
  const link = await repository.upsertLink({
    documentId,
    token: crypto.randomUUID(),
    role,
  });

  await repository.join({ token: link.token, userId: member.id });
};

const lifecycle = async (
  actor: Actor,
  documentId: string,
  action: string,
): Promise<void> => {
  const response = await json(actor, `/documents/${action}`, {
    method: "POST",
    body: { ids: [documentId] },
  });

  expect(response.status).toBe(action === "trash" ? 200 : 204);
};

type Setup = {
  documentId: string;
  owner: Actor;
  editor: Actor;
  viewer: Actor;
  stranger: Actor;
};

const setup = async (): Promise<Setup> => {
  const [owner, editor, viewer, stranger] = await Promise.all([
    signUp(),
    signUp(),
    signUp(),
    signUp(),
  ]);
  const documentId = await createDocument(owner);

  await share(documentId, editor, "editor");
  await share(documentId, viewer, "viewer");

  return { documentId, owner, editor, viewer, stranger };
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
  actor: Actor,
  documentId: string,
  body: Uint8Array | string,
  options: {
    name?: null | string;
    length?: null | number;
    type?: string;
  } = {},
): Promise<Response> => {
  const bytes =
    typeof body === "string" ? new TextEncoder().encode(body) : body;
  const name = options.name === undefined ? "file.bin" : options.name;
  const length =
    options.length === undefined ? bytes.byteLength : options.length;

  return await serverApp.app.request(`/documents/${documentId}/attachments`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${actor.token}`,
      "content-type": options.type ?? "application/octet-stream",
      ...(name === null
        ? {}
        : { "x-attachment-name": encodeURIComponent(name) }),
      ...(length === null ? {} : { "content-length": String(length) }),
    },
    body: bytes,
  });
};

const uploaded = async (
  actor: Actor,
  documentId: string,
  body: Uint8Array | string,
  name = "file.bin",
): Promise<AttachmentDto> => {
  const response = await upload(actor, documentId, body, { name });

  expect(response.status).toBe(201);

  return attachmentValidationSchema.parse(await response.json());
};

const download = async (
  actor: Actor,
  documentId: string,
  attachmentId: string,
  headers: Record<string, string> = {},
): Promise<Response> =>
  await serverApp.app.request(
    `/documents/${documentId}/attachments/${attachmentId}`,
    { headers: { authorization: `Bearer ${actor.token}`, ...headers } },
  );

const rowsOf = async (documentId: string) =>
  await database.client
    .select()
    .from(documentAttachmentModel)
    .where(eq(documentAttachmentModel.documentId, documentId));

const temporaryFiles = async (): Promise<string[]> =>
  await readdir(join(config.attachments.dir, "tmp")).catch(() => []);

const codeOf = async (response: Response): Promise<unknown> =>
  z.object({ code: z.string() }).parse(await response.json()).code;

describe("upload, list, download, delete", () => {
  test("a PNG named .txt with an SVG Content-Type is a PNG", async () => {
    const { documentId, owner } = await setup();
    const response = await upload(owner, documentId, png(40, 30), {
      name: "notes.txt",
      type: "image/svg+xml",
    });

    expect(response.status).toBe(201);

    const created = attachmentValidationSchema.parse(await response.json());

    expect(created).toMatchObject({
      kind: "image",
      name: "notes.txt",
      size: 64,
      contentType: "image/png",
      width: 40,
      height: 30,
    });

    const listed = attachmentListValidationSchema.parse(
      await (await json(owner, `/documents/${documentId}/attachments`)).json(),
    );

    expect(listed.items).toEqual([created]);

    const file = await download(owner, documentId, created.id);

    expect(file.status).toBe(200);
    expect(file.headers.get("content-type")).toBe("image/png");
    expect(file.headers.get("content-length")).toBe("64");
    expect(file.headers.get("content-disposition")).toBe(
      "inline; filename*=UTF-8''notes.txt",
    );
    expect(file.headers.get("x-content-type-options")).toBe("nosniff");
    expect(file.headers.get("content-security-policy")).toBe(
      "default-src 'none'; sandbox",
    );
    expect(file.headers.get("cache-control")).toBe("private, no-cache");
    expect(Array.from(new Uint8Array(await file.arrayBuffer()))).toEqual(
      Array.from(png(40, 30)),
    );
  });

  test("SVG, HTML, PDF and an empty file are files, downloaded only", async () => {
    const { documentId, owner } = await setup();

    for (const [name, body] of [
      ["logo.svg", "<svg><script/></svg>"],
      ["page.html", "<!doctype html><script>alert(1)</script>"],
      ["doc.pdf", "%PDF-1.7 body"],
      ["empty.txt", ""],
    ] as const) {
      const created = await uploaded(owner, documentId, body, name);

      expect(created).toMatchObject({
        kind: "file",
        contentType: "application/octet-stream",
        width: null,
        height: null,
      });

      const file = await download(owner, documentId, created.id);

      expect(file.headers.get("content-type")).toBe("application/octet-stream");
      expect(file.headers.get("content-disposition")).toBe(
        `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
      );
      expect(await file.text()).toBe(body);
    }
  });

  test("a changed name cannot reach the disk path", async () => {
    const { documentId, owner } = await setup();
    const created = await uploaded(owner, documentId, "x", "../../x");
    const [row] = await rowsOf(documentId);

    expect(created.name).toBe("_.._x");
    expect(row?.storageKey).toMatch(/^[0-9a-f-]{36}$/);
    expect(await attachmentStorage.exists(row?.storageKey ?? "")).toBe(true);
  });

  test("If-None-Match gives 304 only while access holds", async () => {
    const { documentId, owner, viewer } = await setup();
    const created = await uploaded(owner, documentId, png());
    const first = await download(viewer, documentId, created.id);
    const etag = first.headers.get("etag") ?? "";

    expect(etag).toMatch(/^"[0-9a-f]{64}"$/);

    const cached = await download(viewer, documentId, created.id, {
      "if-none-match": etag,
    });

    expect(cached.status).toBe(304);
    expect(cached.headers.get("x-content-type-options")).toBe("nosniff");

    await json(owner, `/documents/${documentId}/members/${viewer.id}`, {
      method: "DELETE",
    });

    expect(
      (
        await download(viewer, documentId, created.id, {
          "if-none-match": etag,
        })
      ).status,
    ).toBe(404);
  });

  test("the owner deletes the row and the file, an editor cannot", async () => {
    const { documentId, editor, owner } = await setup();
    const created = await uploaded(editor, documentId, "data");
    const [row] = await rowsOf(documentId);
    const path = `/documents/${documentId}/attachments/${created.id}`;

    expect((await json(editor, path, { method: "DELETE" })).status).toBe(403);
    expect((await json(owner, path, { method: "DELETE" })).status).toBe(204);
    expect(await rowsOf(documentId)).toHaveLength(0);
    expect(await attachmentStorage.exists(row?.storageKey ?? "")).toBe(false);
    expect((await json(owner, path, { method: "DELETE" })).status).toBe(404);
    expect((await download(owner, documentId, created.id)).status).toBe(404);
  });

  test("a document purge removes the rows", async () => {
    const { documentId, owner } = await setup();

    await uploaded(owner, documentId, "x");
    await lifecycle(owner, documentId, "trash");
    await lifecycle(owner, documentId, "purge");

    expect(await rowsOf(documentId)).toHaveLength(0);
  });
});

describe("roles and states", () => {
  test("a viewer reads and downloads but cannot upload, copy or delete", async () => {
    const { documentId, owner, viewer } = await setup();
    const created = await uploaded(owner, documentId, "data");

    expect((await upload(viewer, documentId, "x")).status).toBe(403);
    expect(
      (
        await json(viewer, `/documents/${documentId}/attachments/copy`, {
          method: "POST",
          body: { sourceAttachmentId: created.id },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await json(
          viewer,
          `/documents/${documentId}/attachments/${created.id}`,
          {
            method: "DELETE",
          },
        )
      ).status,
    ).toBe(403);
    expect(
      (await json(viewer, `/documents/${documentId}/attachments`)).status,
    ).toBe(200);
    expect((await download(viewer, documentId, created.id)).status).toBe(200);
    expect(await rowsOf(documentId)).toHaveLength(1);
  });

  test("a stranger, a malformed id and an unknown document are 404", async () => {
    const { documentId, owner, stranger } = await setup();
    const created = await uploaded(owner, documentId, "data");

    expect((await upload(stranger, documentId, "x")).status).toBe(404);
    expect(
      (await json(stranger, `/documents/${documentId}/attachments`)).status,
    ).toBe(404);
    expect((await download(stranger, documentId, created.id)).status).toBe(404);
    expect((await download(owner, documentId, "not-a-uuid")).status).toBe(404);
    expect(
      (await json(owner, `/documents/${crypto.randomUUID()}/attachments`))
        .status,
    ).toBe(404);
  });

  test("an attachment of another document is 404 through this one", async () => {
    const { documentId, owner } = await setup();
    const otherId = await createDocument(owner);
    const created = await uploaded(owner, otherId, "data");

    expect((await download(owner, documentId, created.id)).status).toBe(404);
    expect(
      (
        await json(
          owner,
          `/documents/${documentId}/attachments/${created.id}`,
          {
            method: "DELETE",
          },
        )
      ).status,
    ).toBe(404);
  });

  test("Trash is 404 for everyone, archive works, Restore brings it back", async () => {
    const { documentId, editor, owner } = await setup();
    const created = await uploaded(owner, documentId, "data");

    await lifecycle(owner, documentId, "archive");
    expect((await upload(editor, documentId, "more")).status).toBe(201);
    expect((await download(editor, documentId, created.id)).status).toBe(200);

    await lifecycle(owner, documentId, "trash");

    for (const actor of [owner, editor]) {
      expect((await upload(actor, documentId, "x")).status).toBe(404);
      expect((await download(actor, documentId, created.id)).status).toBe(404);
      expect(
        (await json(actor, `/documents/${documentId}/attachments`)).status,
      ).toBe(404);
    }

    await lifecycle(owner, documentId, "restore");
    expect((await download(owner, documentId, created.id)).status).toBe(200);
  });

  test("a removed member gets 404 at the next request", async () => {
    const { documentId, editor, owner } = await setup();

    await database.client
      .delete(documentMemberModel)
      .where(eq(documentMemberModel.userId, editor.id));

    expect((await upload(editor, documentId, "x")).status).toBe(404);
    expect(
      (await json(owner, `/documents/${documentId}/attachments`)).status,
    ).toBe(200);
  });

  test("no session is 401", async () => {
    const response = await serverApp.app.request(
      `/documents/${crypto.randomUUID()}/attachments`,
      { method: "POST", headers: { "content-length": "1" }, body: "x" },
    );

    expect(response.status).toBe(401);
  });
});

describe("refusals write nothing", () => {
  const expectNothingKept = async (documentId: string): Promise<void> => {
    expect(await rowsOf(documentId)).toHaveLength(0);
    expect(await temporaryFiles()).toHaveLength(0);
  };

  test("411 without Content-Length, 400 for a body that does not match it", async () => {
    const { documentId, owner } = await setup();
    const none = await upload(owner, documentId, "abcdef", { length: null });

    expect(none.status).toBe(411);
    expect(await none.json()).toEqual({
      message: "Content-Length is required",
    });
    expect(
      (await upload(owner, documentId, "abcdef", { length: 100 })).status,
    ).toBe(400);
    expect(
      (await upload(owner, documentId, "abcdef", { length: 3 })).status,
    ).toBe(400);
    expect(
      (await upload(owner, documentId, "abcdef", { length: "x" as never }))
        .status,
    ).toBe(400);
    await expectNothingKept(documentId);
  });

  test("413 file-too-large by Content-Length, before the body is read", async () => {
    const { documentId, owner } = await setup();
    const response = await upload(owner, documentId, "x", {
      length: AttachmentLimit.FILE_MAX_BYTES + 1,
    });

    expect(response.status).toBe(413);
    expect(await codeOf(response)).toBe("file-too-large");
    await expectNothingKept(documentId);
  });

  test("413 image-too-large stops a picture at 10 MiB", async () => {
    const { documentId, owner } = await setup();
    const response = await upload(
      owner,
      documentId,
      png(10, 10, AttachmentLimit.IMAGE_MAX_BYTES + 1024),
    );

    expect(response.status).toBe(413);
    expect(await codeOf(response)).toBe("image-too-large");
    await expectNothingKept(documentId);
  });

  test("422 for names, unreadable and oversized images", async () => {
    const { documentId, owner } = await setup();
    const cases = [
      [await upload(owner, documentId, "x", { name: null }), "invalid-name"],
      [await upload(owner, documentId, "x", { name: ".." }), "invalid-name"],
      [await upload(owner, documentId, png().subarray(0, 20)), "invalid-image"],
      [
        await upload(
          owner,
          documentId,
          png(AttachmentLimit.IMAGE_MAX_SIDE + 1, 10),
        ),
        "image-dimensions",
      ],
      [await upload(owner, documentId, png(10_000, 5000)), "image-dimensions"],
    ] as const;

    for (const [response, code] of cases) {
      expect(response.status).toBe(422);
      expect(await codeOf(response)).toBe(code);
    }

    await expectNothingKept(documentId);
  });

  test("409 document-limit by count and 409 owner-quota", async () => {
    const { documentId, owner } = await setup();
    const row = {
      documentId,
      uploaderId: owner.id,
      name: "seed",
      contentType: "application/octet-stream",
      kind: "file",
      sizeBytes: 1,
      sha256: "0".repeat(64),
    } as const;

    await database.client.insert(documentAttachmentModel).values(
      Array.from({ length: AttachmentLimit.PER_DOCUMENT_COUNT }, () => ({
        ...row,
        storageKey: crypto.randomUUID(),
      })),
    );

    const full = await upload(owner, documentId, "x");

    expect(full.status).toBe(409);
    expect(await codeOf(full)).toBe("document-limit");

    await database.client
      .delete(documentAttachmentModel)
      .where(eq(documentAttachmentModel.documentId, documentId));
    await database.client.insert(documentAttachmentModel).values({
      ...row,
      sizeBytes: AttachmentLimit.PER_DOCUMENT_BYTES,
      storageKey: crypto.randomUUID(),
    });

    const bytes = await upload(owner, documentId, "x");

    expect(bytes.status).toBe(409);
    expect(await codeOf(bytes)).toBe("document-limit");

    const otherId = await createDocument(owner);

    await database.client
      .update(documentAttachmentModel)
      .set({ sizeBytes: AttachmentLimit.PER_OWNER_BYTES })
      .where(eq(documentAttachmentModel.documentId, documentId));

    const quota = await upload(owner, otherId, "x");

    expect(quota.status).toBe(409);
    expect(await codeOf(quota)).toBe("owner-quota");
    expect(await rowsOf(otherId)).toHaveLength(0);
    expect(await temporaryFiles()).toHaveLength(0);
  });

  test("the editor's upload counts against the owner's quota", async () => {
    const { documentId, editor, owner } = await setup();

    await database.client.insert(documentAttachmentModel).values({
      documentId: await createDocument(owner),
      name: "seed",
      contentType: "application/octet-stream",
      kind: "file",
      sizeBytes: AttachmentLimit.PER_OWNER_BYTES,
      sha256: "0".repeat(64),
      storageKey: crypto.randomUUID(),
    });

    const response = await upload(editor, documentId, "x");

    expect(response.status).toBe(409);
    expect(await codeOf(response)).toBe("owner-quota");
  });
});

describe("two uploads at once at a limit", () => {
  const seedRow = (documentId: string, sizeBytes: number) =>
    ({
      documentId,
      name: "seed",
      contentType: "application/octet-stream",
      kind: "file",
      sizeBytes,
      sha256: "0".repeat(64),
      storageKey: crypto.randomUUID(),
    }) as const;

  // Without the document's and the owner's locks both uploads read the same
  // totals and both commit: these tests are what holds the locks in place.
  test("one place left in the document: one 201 and one 409", async () => {
    const { documentId, owner } = await setup();

    await database.client
      .insert(documentAttachmentModel)
      .values(
        Array.from({ length: AttachmentLimit.PER_DOCUMENT_COUNT - 1 }, () =>
          seedRow(documentId, 1),
        ),
      );

    const responses = await Promise.all([
      upload(owner, documentId, "a"),
      upload(owner, documentId, "b"),
    ]);

    expect(responses.map(({ status }) => status).sort()).toEqual([201, 409]);

    const refused = responses.find(({ status }) => status === 409);

    expect(await codeOf(refused as Response)).toBe("document-limit");
    expect(await rowsOf(documentId)).toHaveLength(
      AttachmentLimit.PER_DOCUMENT_COUNT,
    );
    expect(await temporaryFiles()).toHaveLength(0);
  });

  test("one byte left of the owner's quota: one 201 and one 409", async () => {
    const { documentId, owner } = await setup();
    const otherId = await createDocument(owner);

    await database.client
      .insert(documentAttachmentModel)
      .values(
        seedRow(
          await createDocument(owner),
          AttachmentLimit.PER_OWNER_BYTES - 1,
        ),
      );

    const responses = await Promise.all([
      upload(owner, documentId, "a"),
      upload(owner, otherId, "b"),
    ]);

    expect(responses.map(({ status }) => status).sort()).toEqual([201, 409]);

    const refused = responses.find(({ status }) => status === 409);

    expect(await codeOf(refused as Response)).toBe("owner-quota");
    expect(
      (await rowsOf(documentId)).length + (await rowsOf(otherId)).length,
    ).toBe(1);
    expect(await temporaryFiles()).toHaveLength(0);
  });
});

describe("copy", () => {
  test("a copy is a new row with its own file", async () => {
    const { documentId, owner } = await setup();
    const targetId = await createDocument(owner);
    const created = await uploaded(owner, documentId, png(7, 5), "pic.png");
    const response = await json(
      owner,
      `/documents/${targetId}/attachments/copy`,
      {
        method: "POST",
        body: { sourceAttachmentId: created.id },
      },
    );

    expect(response.status).toBe(201);

    const copy = attachmentValidationSchema.parse(await response.json());
    const [source] = await rowsOf(documentId);
    const [target] = await rowsOf(targetId);

    expect(copy).toMatchObject({
      kind: "image",
      name: "pic.png",
      width: 7,
      height: 5,
    });
    expect(copy.id).not.toBe(created.id);
    expect(target?.storageKey).not.toBe(source?.storageKey);
    expect(target?.sha256).toBe(source?.sha256);
    expect(await attachmentStorage.exists(source?.storageKey ?? "")).toBe(true);
    expect(await attachmentStorage.exists(target?.storageKey ?? "")).toBe(true);
    expect((await download(owner, targetId, copy.id)).status).toBe(200);

    await json(owner, `/documents/${documentId}/attachments/${created.id}`, {
      method: "DELETE",
    });

    expect((await download(owner, targetId, copy.id)).status).toBe(200);
  });

  test("a source the caller cannot read is 404, a bad body 422", async () => {
    const { documentId, owner } = await setup();
    const created = await uploaded(owner, documentId, "data");
    const mine = await signUp();
    const minePath = `/documents/${await createDocument(mine)}/attachments`;
    const copy = async (body: unknown) =>
      await json(mine, `${minePath}/copy`, { method: "POST", body });

    expect((await copy({ sourceAttachmentId: created.id })).status).toBe(404);
    expect(
      (await copy({ sourceAttachmentId: crypto.randomUUID() })).status,
    ).toBe(404);
    expect((await copy({ sourceAttachmentId: "nope" })).status).toBe(422);
    expect((await copy({ sourceAttachmentId: created.id, x: 1 })).status).toBe(
      422,
    );
    expect(await temporaryFiles()).toHaveLength(0);
  });

  test("a source in Trash is 404 for the caller", async () => {
    const { documentId, owner } = await setup();
    const targetId = await createDocument(owner);
    const created = await uploaded(owner, documentId, "data");

    await lifecycle(owner, documentId, "trash");

    expect(
      (
        await json(owner, `/documents/${targetId}/attachments/copy`, {
          method: "POST",
          body: { sourceAttachmentId: created.id },
        })
      ).status,
    ).toBe(404);
  });
});

describe("write limiter", () => {
  test("the 31st write in a minute is 429 with Retry-After", async () => {
    const { documentId, owner } = await setup();
    const copy = async () =>
      await json(owner, `/documents/${documentId}/attachments/copy`, {
        method: "POST",
        body: { sourceAttachmentId: crypto.randomUUID() },
      });

    for (let index = 0; index < AttachmentLimit.WRITES_PER_MINUTE; index += 1) {
      expect((await copy()).status).toBe(404);
    }

    const limited = await copy();

    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).toBe("2");
    expect((await upload(owner, documentId, "x")).status).toBe(429);
    expect(await rowsOf(documentId)).toHaveLength(0);
  });
});
