import {
  ACCEPTED_PREVIOUS_SCHEMA_VERSIONS,
  COLLABORATION_FRAGMENT_NAME,
  type DocumentContent,
  documentContentToYXmlFragment,
  documentResponseValidationSchema,
  documentVersionDetailValidationSchema,
  documentVersionListValidationSchema,
  encodeCollaborationState,
  getDocumentSchemaVersion,
} from "@shared/index";
import { afterEach, describe, expect, test } from "bun:test";
import { and, eq, inArray } from "drizzle-orm";
import * as Y from "yjs";
import { z } from "zod";
import { documentVersionReservationModel } from "./document-version-reservation.model";
import { documentVersionModel } from "./document-version.model";
import { DocumentVersionRepository } from "./document-version.repository";
import { DocumentVersionService } from "./document-version.service";
import { prepareDocumentSnapshot } from "./libs/helpers/helpers";
import { database } from "~/libs/packages/database/database";
import { serverApp } from "~/libs/packages/server-application/server-application";
import { documentMemberModel } from "~/packages/document-sharing/document-member.model";
import { DocumentSharingRepository } from "~/packages/document-sharing/document-sharing.repository";
import { documentModel } from "~/packages/documents/document.model";
import { userModel } from "~/packages/users/user.model";

const ids: string[] = [];
afterEach(async () => {
  if (ids.length > 0)
    await database.client
      .delete(userModel)
      .where(inArray(userModel.id, ids.splice(0)));
});
type Actor = { id: string; token: string };
const signUp = async (): Promise<Actor> => {
  const response = await serverApp.app.request("/auth/sign-up", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      fullName: "History Tester",
      email: `history-${crypto.randomUUID()}@example.com`,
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
const request = async (
  actor: Actor | null,
  path: string,
  options: {
    method?: "GET" | "POST" | "DELETE" | "PATCH";
    body?: unknown;
  } = {},
): Promise<Response> =>
  await serverApp.app.request(path, {
    method: options.method ?? "GET",
    headers: {
      "content-type": "application/json",
      ...(actor === null ? {} : { authorization: `Bearer ${actor.token}` }),
    },
    ...(options.body === undefined
      ? {}
      : { body: JSON.stringify(options.body) }),
  });
const content = (text: string): DocumentContent => ({
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text }] }],
});
const state = (value: DocumentContent): string => {
  const doc = new Y.Doc();
  documentContentToYXmlFragment(
    value,
    doc.getXmlFragment(COLLABORATION_FRAGMENT_NAME),
  );
  const encoded = encodeCollaborationState(Y.encodeStateAsUpdate(doc));
  doc.destroy();
  return encoded;
};
const createDocument = async (actor: Actor, draftId?: string) => {
  const response = await request(actor, "/documents", {
    method: "POST",
    body: {
      state: state(content("initial")),
      ...(draftId === undefined ? {} : { draftId }),
    },
  });
  expect([200, 201]).toContain(response.status);
  return documentResponseValidationSchema.parse(await response.json());
};
const path = (id: string): string => `/documents/${id}/versions`;
const list = async (actor: Actor, id: string, query = "") => {
  const response = await request(actor, path(id) + query);
  expect(response.status).toBe(200);
  return documentVersionListValidationSchema.parse(await response.json());
};
const named = async (actor: Actor, id: string, name = "Checkpoint") => {
  const response = await request(actor, path(id), {
    method: "POST",
    body: { name },
  });
  expect(response.status).toBe(201);
  return documentVersionDetailValidationSchema.parse(await response.json());
};
const lifecycle = async (actor: Actor, id: string, action: string) => {
  const response = await request(actor, `/documents/${action}`, {
    method: "POST",
    body: { ids: [id] },
  });
  expect(response.status).toBe(action === "trash" ? 200 : 204);
};
const join = async ({
  member,
  id,
  role = "viewer",
}: {
  owner: Actor;
  member: Actor;
  id: string;
  role?: "viewer" | "editor";
}) => {
  const repository = new DocumentSharingRepository(database.client);
  const token = crypto.randomUUID();
  await repository.upsertLink({ documentId: id, token, role });
  const result = await repository.join({ token, userId: member.id });
  expect(result?.documentId).toBe(id);
  return { repository, token };
};
const service = () =>
  new DocumentVersionService(new DocumentVersionRepository(database.client));

describe("document version API and durable storage", () => {
  test("creates one atomic baseline for a document and for repeated draft creation", async () => {
    const owner = await signUp();
    const draft = crypto.randomUUID();
    const [first, repeat] = await Promise.all([
      createDocument(owner, draft),
      createDocument(owner, draft),
    ]);
    expect(first.id).toBe(repeat.id);
    const history = await list(owner, first.id);
    expect(history.items).toHaveLength(1);
    expect(history.items[0]).toMatchObject({
      kind: "baseline",
      historySequence: 1,
      checkpointCreatorId: null,
    });
    expect(history.restoreEnabled).toBe(false);
    const [stored] = await database.client
      .select()
      .from(documentModel)
      .where(eq(documentModel.id, first.id));
    expect(stored?.generation).toMatch(/^[a-f0-9-]{36}$/u);
    expect(stored?.lastHistorySequence).toBe(1);
  });

  test("reads immutable independent payload through a new repository and service", async () => {
    const owner = await signUp();
    const doc = await createDocument(owner);
    const checkpoint = await named(owner, doc.id, "  Release 📄  ");
    expect(checkpoint.version.name).toBe("Release 📄");
    expect(checkpoint.version.checkpointCreatorId).toBe(owner.id);
    await database.client
      .update(documentModel)
      .set({ content: content("later"), title: "later" })
      .where(eq(documentModel.id, doc.id));
    await database.client
      .delete(documentVersionModel)
      .where(
        and(
          eq(documentVersionModel.documentId, doc.id),
          eq(documentVersionModel.kind, "baseline"),
        ),
      );
    const reread = await service().find({
      documentId: doc.id,
      userId: owner.id,
      versionId: checkpoint.version.id,
    });
    expect(reread).toEqual(checkpoint);
    // A fresh Bun process has no original room or registry to read from.
    const reader = Bun.spawn({
      cmd: [
        "bun",
        "-e",
        `
          import { database } from "./src/libs/packages/database/database";
          import { DocumentVersionRepository } from "./src/packages/document-versions/document-version.repository";
          import { DocumentVersionService } from "./src/packages/document-versions/document-version.service";
          import { z } from "zod";
          const accessed = z.object({ documentId: z.guid(), userId: z.guid(), versionId: z.guid() })
            .parse(JSON.parse(Bun.env["DOCUMENT_VERSION_TEST_ACCESS"] ?? "{}"));
          try {
            console.log(JSON.stringify(await new DocumentVersionService(new DocumentVersionRepository(database.client)).find(accessed)));
          } finally { await database.close(); }
        `,
      ],
      env: {
        ...Bun.env,
        DOCUMENT_VERSION_TEST_ACCESS: JSON.stringify({
          documentId: doc.id,
          userId: owner.id,
          versionId: checkpoint.version.id,
        }),
      },
      stdout: "pipe",
      stderr: "pipe",
    });
    const persisted = documentVersionDetailValidationSchema.parse(
      JSON.parse(await new Response(reader.stdout).text()),
    );
    expect(await reader.exited).toBe(0);
    expect(persisted).toEqual(checkpoint);
    expect(reread.compatible && reread.content).toEqual({
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "initial" }] },
      ],
    });
    expect(
      (
        await request(owner, path(doc.id) + "/" + checkpoint.version.id, {
          method: "PATCH",
          body: { name: "changed" },
        })
      ).status,
    ).toBe(404);
    // The restore endpoints exist but this server is not in strict mode
    // (ADR-0017, decision 6): they refuse whatever the document is.
    const disabled = await request(
      owner,
      path(doc.id) + "/" + checkpoint.version.id + "/restore",
      {
        method: "POST",
        body: { token: "x", operationId: crypto.randomUUID() },
      },
    );
    expect(disabled.status).toBe(409);
    expect(await disabled.json()).toMatchObject({ code: "restore-disabled" });
    expect(
      (
        await request(owner, path(doc.id) + "/restore-preparation", {
          method: "POST",
        })
      ).status,
    ).toBe(409);
  });

  test("metadata pages use exclusive sequence cursors at identical dates without skips", async () => {
    const owner = await signUp();
    const doc = await createDocument(owner);
    await Promise.all(
      Array.from({ length: 7 }, (_, index) =>
        named(owner, doc.id, String(index)),
      ),
    );
    await database.client
      .update(documentVersionModel)
      .set({ createdAt: new Date("2026-01-01T00:00:00Z") })
      .where(eq(documentVersionModel.documentId, doc.id));
    const sequences: number[] = [];
    let cursor: string | null = null;
    do {
      const page = await list(
        owner,
        doc.id,
        "?pageSize=3" + (cursor === null ? "" : "&before=" + cursor),
      );
      for (const item of page.items) {
        expect("content" in item).toBe(false);
        sequences.push(item.historySequence);
      }
      cursor = page.nextCursor;
      if (sequences.length === 3)
        await named(owner, doc.id, "newer after page");
    } while (cursor !== null);
    expect(sequences).toEqual([8, 7, 6, 5, 4, 3, 2, 1]);
  });

  test("current live content wins without changing current projection or edited time", async () => {
    const owner = await signUp();
    const doc = await createDocument(owner);
    const versions = service();
    versions.setLiveDocumentSource({
      withCurrentSnapshot: async (_id, callback) =>
        await callback(() => content("accepted but unflushed")),
    });
    const point = await versions.create({
      documentId: doc.id,
      userId: owner.id,
      payload: { name: "live" },
    });
    expect(point.compatible && point.content).toEqual({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [{ type: "text", text: "accepted but unflushed" }],
        },
      ],
    });
    const current = documentResponseValidationSchema.parse(
      await (await request(owner, "/documents/" + doc.id)).json(),
    );
    expect(current).toEqual(doc);
  });

  test("legacy first history request creates a baseline once and does not recreate pruned history", async () => {
    const owner = await signUp();
    const doc = await createDocument(owner);
    await database.client
      .delete(documentVersionModel)
      .where(eq(documentVersionModel.documentId, doc.id));
    await database.client
      .update(documentModel)
      .set({ lastHistorySequence: 0 })
      .where(eq(documentModel.id, doc.id));
    const [left, right] = await Promise.all([
      list(owner, doc.id),
      list(owner, doc.id),
    ]);
    expect(left.items).toHaveLength(1);
    expect(right.items).toHaveLength(1);
    expect(left.items[0]?.id).toBe(right.items[0]?.id);
    await database.client
      .delete(documentVersionModel)
      .where(eq(documentVersionModel.documentId, doc.id));
    expect((await list(owner, doc.id)).items).toHaveLength(0);
  });

  test("enforces current membership floor, preserves it for upgrades and resets it on rejoin", async () => {
    const owner = await signUp();
    const member = await signUp();
    const doc = await createDocument(owner);
    const old = await named(owner, doc.id, "before join");
    const { repository, token } = await join({ owner, member, id: doc.id });
    expect((await list(member, doc.id)).items).toHaveLength(0);
    expect(
      (await request(member, path(doc.id) + "/" + old.version.id)).status,
    ).toBe(404);
    const visible = await named(owner, doc.id, "after join");
    expect((await list(member, doc.id)).items.map((item) => item.id)).toEqual([
      visible.version.id,
    ]);
    expect(
      (
        await request(member, path(doc.id), {
          method: "POST",
          body: { name: "viewer" },
        })
      ).status,
    ).toBe(403);
    const floor = (
      await database.client
        .select()
        .from(documentMemberModel)
        .where(
          and(
            eq(documentMemberModel.documentId, doc.id),
            eq(documentMemberModel.userId, member.id),
          ),
        )
    )[0]?.historyFloor;
    await repository.upsertLink({ documentId: doc.id, token, role: "editor" });
    await repository.join({ token, userId: member.id });
    await repository.updateMemberRole({
      documentId: doc.id,
      userId: member.id,
      role: "viewer",
    });
    await repository.updateMemberRole({
      documentId: doc.id,
      userId: member.id,
      role: "editor",
    });
    expect(
      (
        await database.client
          .select()
          .from(documentMemberModel)
          .where(
            and(
              eq(documentMemberModel.documentId, doc.id),
              eq(documentMemberModel.userId, member.id),
            ),
          )
      )[0]?.historyFloor,
    ).toBe(floor);
    await named(member, doc.id, "editor checkpoint");
    expect(
      (
        await request(member, path(doc.id) + "/" + visible.version.id, {
          method: "DELETE",
          body: { confirm: true },
        })
      ).status,
    ).toBe(403);
    await repository.deleteMember({ documentId: doc.id, userId: member.id });
    expect((await request(member, path(doc.id))).status).toBe(404);
    expect(
      (await request(member, path(doc.id) + "/" + visible.version.id)).status,
    ).toBe(404);
    await repository.join({ token, userId: member.id });
    expect((await list(member, doc.id)).items).toHaveLength(0);
    expect(
      (await request(member, path(doc.id) + "/" + visible.version.id)).status,
    ).toBe(404);
  });

  test("membership join and sequence allocation serialize under the parent row lock", async () => {
    const owner = await signUp();
    const member = await signUp();
    const doc = await createDocument(owner);
    const sharing = new DocumentSharingRepository(database.client);
    const token = crypto.randomUUID();
    await sharing.upsertLink({ documentId: doc.id, token, role: "viewer" });
    let unlocked: () => void = () => {};
    const release = new Promise<void>((resolve) => {
      unlocked = resolve;
    });
    let locked: () => void = () => {};
    const ready = new Promise<void>((resolve) => {
      locked = resolve;
    });
    const write = new DocumentVersionRepository(database.client).withDocument(
      { documentId: doc.id, userId: owner.id },
      async (document, repository) => {
        const sequence = await repository.nextSequence(doc.id);
        await repository.create({
          ...prepareDocumentSnapshot(content("before membership")),
          documentId: doc.id,
          sourceGeneration: document.generation,
          historySequence: sequence,
          kind: "automatic",
        });
        locked();
        await release;
      },
    );
    await ready;
    const joining = sharing.join({ token, userId: member.id });
    await Bun.sleep(20);
    unlocked();
    await Promise.all([write, joining]);
    expect((await list(member, doc.id)).items).toHaveLength(0);
    await named(owner, doc.id, "visible later");
    expect((await list(member, doc.id)).items).toHaveLength(1);
  });

  test("refuses inaccessible ids and document/version mismatches without disclosure", async () => {
    const owner = await signUp();
    const stranger = await signUp();
    const doc = await createDocument(owner);
    const other = await createDocument(owner);
    const point = await named(owner, doc.id);
    for (const actor of [stranger]) {
      for (const method of ["GET", "POST"] as const) {
        expect(
          (
            await request(actor, path(doc.id), {
              method,
              ...(method === "POST" ? { body: { name: "secret" } } : {}),
            })
          ).status,
        ).toBe(404);
      }
      expect(
        (await request(actor, path(doc.id) + "/" + point.version.id)).status,
      ).toBe(404);
      expect(
        (
          await request(actor, path(doc.id) + "/" + point.version.id, {
            method: "DELETE",
            body: { confirm: true },
          })
        ).status,
      ).toBe(404);
    }
    expect(
      (await request(owner, path(other.id) + "/" + point.version.id)).status,
    ).toBe(404);
    expect((await request(owner, "/documents/bad/versions")).status).toBe(404);
    expect(
      (
        await request(null, path(doc.id), {
          method: "POST",
          body: { name: "x".repeat(5000) },
        })
      ).status,
    ).toBe(401);
  });

  test("archive permits only owner reads, trash hides all history, purge cascades versions and reservations", async () => {
    const owner = await signUp();
    const member = await signUp();
    const doc = await createDocument(owner);
    await join({ owner, member, id: doc.id, role: "editor" });
    const point = await named(owner, doc.id);
    await lifecycle(owner, doc.id, "archive");
    expect((await list(owner, doc.id)).items.length).toBe(2);
    expect((await request(member, path(doc.id))).status).toBe(404);
    expect(
      (
        await request(owner, path(doc.id), {
          method: "POST",
          body: { name: "archived" },
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await request(owner, path(doc.id) + "/" + point.version.id, {
          method: "DELETE",
          body: { confirm: true },
        })
      ).status,
    ).toBe(409);
    await lifecycle(owner, doc.id, "unarchive");
    await new DocumentVersionRepository(database.client).withDocument(
      { documentId: doc.id, userId: owner.id },
      async (_document, repository) => {
        await repository.reserve({
          documentId: doc.id,
          versionId: point.version.id,
          expiresAt: new Date(Date.now() + 60_000),
        });
      },
    );
    await lifecycle(owner, doc.id, "trash");
    expect((await request(owner, path(doc.id))).status).toBe(404);
    expect(
      (await request(member, path(doc.id) + "/" + point.version.id)).status,
    ).toBe(404);
    await lifecycle(owner, doc.id, "restore");
    expect((await list(owner, doc.id)).items.length).toBe(2);
    await lifecycle(owner, doc.id, "trash");
    await lifecycle(owner, doc.id, "purge");
    expect(
      (await request(owner, path(doc.id) + "/" + point.version.id)).status,
    ).toBe(404);
    expect(
      await database.client
        .select()
        .from(documentVersionModel)
        .where(eq(documentVersionModel.documentId, doc.id)),
    ).toEqual([]);
    expect(
      await database.client
        .select()
        .from(documentVersionReservationModel)
        .where(eq(documentVersionReservationModel.documentId, doc.id)),
    ).toEqual([]);
  });

  test("validates body, Unicode names, pagination, size and corrupt snapshots before mutation", async () => {
    const owner = await signUp();
    const doc = await createDocument(owner);
    for (const body of [
      {},
      { name: " " },
      { name: "📄".repeat(121) },
      { name: "ok", content: content("injected") },
    ]) {
      expect(
        (await request(owner, path(doc.id), { method: "POST", body })).status,
      ).toBe(422);
    }
    for (const query of [
      "?before=0",
      "?pageSize=51",
      "?pageSize=2&pageSize=3",
      "?before=1.5",
    ]) {
      expect((await request(owner, path(doc.id) + query)).status).toBe(422);
    }
    expect(
      (
        await request(owner, path(doc.id), {
          method: "POST",
          body: { name: "x".repeat(5000) },
        })
      ).status,
    ).toBe(413);
    const before = await list(owner, doc.id);
    const versions = service();
    versions.setLiveDocumentSource({
      withCurrentSnapshot: async (_id, callback) =>
        await callback(() => content("x".repeat(1_048_576))),
    });
    await expect(
      versions.create({
        documentId: doc.id,
        userId: owner.id,
        payload: { name: "too big" },
      }),
    ).rejects.toThrow("invalid or incompatible");
    expect(await list(owner, doc.id)).toEqual(before);
    const point = await named(owner, doc.id, "📄".repeat(120));
    // The schema directly before image and file is still readable
    // (ADR-0022, decision 5); any other is not.
    await database.client
      .update(documentVersionModel)
      .set({ schemaVersion: ACCEPTED_PREVIOUS_SCHEMA_VERSIONS[0] ?? "" })
      .where(eq(documentVersionModel.id, point.version.id));
    const previous = documentVersionDetailValidationSchema.parse(
      await (
        await request(owner, path(doc.id) + "/" + point.version.id)
      ).json(),
    );
    expect(previous.compatible).toBe(true);
    await database.client
      .update(documentVersionModel)
      .set({ schemaVersion: "unknown-schema" })
      .where(eq(documentVersionModel.id, point.version.id));
    const response = await request(
      owner,
      path(doc.id) + "/" + point.version.id,
    );
    expect(response.status).toBe(200);
    const unsupported = documentVersionDetailValidationSchema.parse(
      await response.json(),
    );
    expect(unsupported.compatible).toBe(false);
    expect("content" in unsupported).toBe(false);
    await database.client
      .update(documentVersionModel)
      .set({
        schemaVersion: getDocumentSchemaVersion(),
        content: content("tampered"),
      })
      .where(eq(documentVersionModel.id, point.version.id));
    expect(
      (await request(owner, path(doc.id) + "/" + point.version.id)).status,
    ).toBe(422);
  });

  test("concurrent named quota has one final slot; explicit owner cleanup frees it", async () => {
    const owner = await signUp();
    const doc = await createDocument(owner);
    const [row] = await database.client
      .select({ generation: documentModel.generation })
      .from(documentModel)
      .where(eq(documentModel.id, doc.id));
    if (row === undefined) throw new Error("Missing fixture document");
    await database.client.insert(documentVersionModel).values(
      Array.from({ length: 49 }, (_, index) => ({
        ...prepareDocumentSnapshot(content("protected")),
        documentId: doc.id,
        sourceGeneration: row.generation,
        historySequence: index + 2,
        kind: "named" as const,
        name: "seed " + index,
      })),
    );
    await database.client
      .update(documentModel)
      .set({ lastHistorySequence: 50 })
      .where(eq(documentModel.id, doc.id));
    const outcomes = await Promise.all(
      ["one", "two"].map((name) =>
        request(owner, path(doc.id), { method: "POST", body: { name } }),
      ),
    );
    expect(outcomes.map((response) => response.status).sort()).toEqual([
      201, 409,
    ]);
    const history = await list(owner, doc.id, "?pageSize=50");
    const chosen = history.items[0];
    if (chosen === undefined) throw new Error("Missing version");
    expect(
      (
        await request(owner, path(doc.id) + "/" + chosen.id, {
          method: "DELETE",
          body: { confirm: false },
        })
      ).status,
    ).toBe(422);
    expect(
      (
        await request(owner, path(doc.id) + "/" + chosen.id, {
          method: "DELETE",
          body: { confirm: true },
        })
      ).status,
    ).toBe(204);
    await named(owner, doc.id, "quota freed");
    const baseline = (
      await database.client
        .select()
        .from(documentVersionModel)
        .where(
          and(
            eq(documentVersionModel.documentId, doc.id),
            eq(documentVersionModel.kind, "baseline"),
          ),
        )
    )[0];
    expect(
      (
        await request(owner, path(doc.id) + "/" + baseline?.id, {
          method: "DELETE",
          body: { confirm: true },
        })
      ).status,
    ).toBe(403);
  });

  test("reserved protected versions cannot be deleted until the unfinished reservation expires", async () => {
    const owner = await signUp();
    const doc = await createDocument(owner);
    const point = await named(owner, doc.id);
    const repository = new DocumentVersionRepository(database.client);
    await repository.withDocument(
      { documentId: doc.id, userId: owner.id },
      async (_document, scoped) => {
        await scoped.reserve({
          documentId: doc.id,
          versionId: point.version.id,
          expiresAt: new Date(Date.now() + 60_000),
        });
      },
    );
    expect(
      (
        await request(owner, path(doc.id) + "/" + point.version.id, {
          method: "DELETE",
          body: { confirm: true },
        })
      ).status,
    ).toBe(409);
    await database.client
      .update(documentVersionReservationModel)
      .set({ expiresAt: new Date(0) })
      .where(eq(documentVersionReservationModel.documentId, doc.id));
    expect(
      (
        await request(owner, path(doc.id) + "/" + point.version.id, {
          method: "DELETE",
          body: { confirm: true },
        })
      ).status,
    ).toBe(204);
    expect(
      (await request(owner, path(doc.id) + "/" + point.version.id)).status,
    ).toBe(404);
  });

  test("purge during capture cannot recreate the document or its versions", async () => {
    const owner = await signUp();
    const doc = await createDocument(owner);
    const versions = service();
    let captured: () => void = () => {};
    const ready = new Promise<void>((resolve) => {
      captured = resolve;
    });
    let continueCapture: () => void = () => {};
    const release = new Promise<void>((resolve) => {
      continueCapture = resolve;
    });
    versions.setLiveDocumentSource({
      withCurrentSnapshot: async (_id, callback) => {
        captured();
        await release;
        return await callback(() => content("accepted before purge"));
      },
    });
    const creating = versions.create({
      documentId: doc.id,
      userId: owner.id,
      payload: { name: "racing purge" },
    });
    const outcome = creating.then(
      () => null,
      (error: unknown) => error,
    );
    await ready;
    await lifecycle(owner, doc.id, "trash");
    await lifecycle(owner, doc.id, "purge");
    continueCapture();
    expect(await outcome).toMatchObject({ message: "Document not found" });
    expect(
      await database.client
        .select()
        .from(documentVersionModel)
        .where(eq(documentVersionModel.documentId, doc.id)),
    ).toEqual([]);
  });

  test("denies capture before access grant and rejects revoke/rejoin during capture", async () => {
    const owner = await signUp();
    const member = await signUp();
    const doc = await createDocument(owner);
    const versions = service();
    let touches = 0;
    versions.setLiveDocumentSource({
      withCurrentSnapshot: async (_id, callback) => {
        touches += 1;
        return await callback(() => content("private"));
      },
    });
    await expect(
      versions.list({ documentId: doc.id, userId: member.id, pageSize: 20 }),
    ).rejects.toThrow("Document not found");
    expect(touches).toBe(0);
    const { repository, token } = await join({
      owner,
      member,
      id: doc.id,
      role: "editor",
    });
    let captured: () => void = () => {};
    const ready = new Promise<void>((resolve) => {
      captured = resolve;
    });
    let unblock: () => void = () => {};
    const release = new Promise<void>((resolve) => {
      unblock = resolve;
    });
    versions.setLiveDocumentSource({
      withCurrentSnapshot: async (_id, callback) => {
        captured();
        await release;
        return await callback(() => content("before revoked membership"));
      },
    });
    const outcome = versions
      .create({
        documentId: doc.id,
        userId: member.id,
        payload: { name: "old membership" },
      })
      .then(
        () => null,
        (error: unknown) => error,
      );
    await ready;
    await repository.deleteMember({ documentId: doc.id, userId: member.id });
    await repository.join({ token, userId: member.id });
    unblock();
    expect(await outcome).toMatchObject({ message: "Document not found" });
    expect((await list(owner, doc.id)).items).toHaveLength(1);
  });

  test("owner capture reads content only after the joining membership releases the document lock", async () => {
    const owner = await signUp();
    const member = await signUp();
    const doc = await createDocument(owner);
    const versions = service();
    const token = crypto.randomUUID();
    await new DocumentSharingRepository(database.client).upsertLink({
      documentId: doc.id,
      token,
      role: "viewer",
    });
    let enter: () => void = () => {};
    const entered = new Promise<void>((resolve) => {
      enter = resolve;
    });
    let proceed: () => void = () => {};
    const proceedCapture = new Promise<void>((resolve) => {
      proceed = resolve;
    });
    let readCount = 0;
    let current = content("before membership");
    versions.setLiveDocumentSource({
      withCurrentSnapshot: async (_id, callback) => {
        enter();
        await proceedCapture;
        return await callback(() => {
          readCount += 1;
          return current;
        });
      },
    });
    const creating = versions.create({
      documentId: doc.id,
      userId: owner.id,
      payload: { name: "racing join" },
    });
    await entered;
    let joined: () => void = () => {};
    const ready = new Promise<void>((resolve) => {
      joined = resolve;
    });
    let unlock: () => void = () => {};
    const release = new Promise<void>((resolve) => {
      unlock = resolve;
    });
    const joining = database.transaction(async (executor) => {
      await new DocumentSharingRepository(executor).join({
        token,
        userId: member.id,
      });
      joined();
      await release;
    });
    await ready;
    proceed();
    await Bun.sleep(20);
    expect(readCount).toBe(0);
    current = content("current after membership");
    unlock();
    await joining;
    const point = await creating;
    expect(point.compatible && point.content).toEqual({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [{ type: "text", text: "current after membership" }],
        },
      ],
    });
    const visible = await list(member, doc.id);
    expect(visible.items.map((item) => item.id)).toEqual([point.version.id]);
  });

  test("reservation and deletion serialize without deleting a version held by an unfinished restore", async () => {
    const owner = await signUp();
    const doc = await createDocument(owner);
    const point = await named(owner, doc.id);
    let held: () => void = () => {};
    const ready = new Promise<void>((resolve) => {
      held = resolve;
    });
    let unlock: () => void = () => {};
    const release = new Promise<void>((resolve) => {
      unlock = resolve;
    });
    const reserving = new DocumentVersionRepository(
      database.client,
    ).withDocument(
      { documentId: doc.id, userId: owner.id },
      async (_document, scoped) => {
        await scoped.reserve({
          documentId: doc.id,
          versionId: point.version.id,
          expiresAt: new Date(Date.now() + 60_000),
        });
        held();
        await release;
      },
    );
    await ready;
    const deletion = request(owner, path(doc.id) + "/" + point.version.id, {
      method: "DELETE",
      body: { confirm: true },
    });
    await Bun.sleep(20);
    unlock();
    await reserving;
    expect((await deletion).status).toBe(409);
    expect(
      (await request(owner, path(doc.id) + "/" + point.version.id)).status,
    ).toBe(200);
  });

  test("deleting a checkpoint creator keeps its snapshot without retaining personal data", async () => {
    const owner = await signUp();
    const editor = await signUp();
    const doc = await createDocument(owner);
    await join({ owner, member: editor, id: doc.id, role: "editor" });
    const point = await named(editor, doc.id);
    await database.client.delete(userModel).where(eq(userModel.id, editor.id));
    const response = await request(
      owner,
      path(doc.id) + "/" + point.version.id,
    );
    expect(response.status).toBe(200);
    const detail = documentVersionDetailValidationSchema.parse(
      await response.json(),
    );
    expect(detail.version.checkpointCreatorId).toBeNull();
    expect(detail.compatible && detail.content).toEqual(
      point.compatible && point.content,
    );
    expect("email" in detail.version).toBe(false);
  });
});
