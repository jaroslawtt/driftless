import {
  COLLABORATION_FRAGMENT_NAME,
  type DocumentContent,
  documentContentToYXmlFragment,
  documentResponseValidationSchema,
  DocumentVersionKind,
  DocumentVersionLimit,
  encodeCollaborationState,
  getDocumentSchemaVersion,
} from "@shared/index";
import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { asc, eq, inArray } from "drizzle-orm";
import * as Y from "yjs";
import { z } from "zod";
import { documentVersionReservationModel } from "./document-version-reservation.model";
import { documentVersionModel } from "./document-version.model";
import { DocumentVersionRepository } from "./document-version.repository";
import { DocumentVersionService } from "./document-version.service";
import { prepareDocumentSnapshot } from "./libs/helpers/helpers";
import { database } from "~/libs/packages/database/database";
import { serverApp } from "~/libs/packages/server-application/server-application";
import { documentModel } from "~/packages/documents/document.model";
import { DocumentRepository } from "~/packages/documents/documents";
import { userModel } from "~/packages/users/user.model";

const userIds: string[] = [];
afterEach(async () => {
  if (userIds.length > 0)
    await database.client
      .delete(userModel)
      .where(inArray(userModel.id, userIds.splice(0)));
});

const content = (text: string): DocumentContent => ({
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text }] }],
});
const signUp = async () => {
  const response = await serverApp.app.request("/auth/sign-up", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      fullName: "Auto Tester",
      email: `auto-${crypto.randomUUID()}@example.com`,
      password: "lovelace1",
      hasAcceptedTerms: true,
    }),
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
const createDocument = async () => {
  const owner = await signUp();
  const doc = new Y.Doc();
  documentContentToYXmlFragment(
    content("initial"),
    doc.getXmlFragment(COLLABORATION_FRAGMENT_NAME),
  );
  const response = await serverApp.app.request("/documents", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${owner.token}`,
    },
    body: JSON.stringify({
      state: encodeCollaborationState(Y.encodeStateAsUpdate(doc)),
    }),
  });
  return documentResponseValidationSchema.parse(await response.json()).id;
};
const setContent = async (id: string, value: DocumentContent) => {
  await database.client
    .update(documentModel)
    .set({ content: value, updatedAt: new Date() })
    .where(eq(documentModel.id, id));
};
const versions = async (id: string) =>
  await database.client
    .select()
    .from(documentVersionModel)
    .where(eq(documentVersionModel.documentId, id))
    .orderBy(asc(documentVersionModel.historySequence));
const service = () =>
  new DocumentVersionService(new DocumentVersionRepository(database.client));
const makeLegacy = async (id: string) => {
  await database.client
    .delete(documentVersionModel)
    .where(eq(documentVersionModel.documentId, id));
  await database.client
    .update(documentModel)
    .set({ lastHistorySequence: 0 })
    .where(eq(documentModel.id, id));
};
// Direct rows with a controlled age and size, in sequence order.
const seed = async (
  id: string,
  rows: {
    ageMs?: number;
    bytes?: number;
    kind?: "automatic" | "baseline" | "before-restore" | "named";
  }[],
  now = Date.now(),
) => {
  const [document] = await database.client
    .select({
      generation: documentModel.generation,
      last: documentModel.lastHistorySequence,
    })
    .from(documentModel)
    .where(eq(documentModel.id, id));
  const start = document?.last ?? 0;
  const inserted = await database.client
    .insert(documentVersionModel)
    .values(
      rows.map((row, index) => {
        const kind = row.kind ?? "automatic";
        return {
          documentId: id,
          historySequence: start + index + 1,
          createdAt: new Date(now - (row.ageMs ?? 0)),
          schemaVersion: getDocumentSchemaVersion(),
          contentHash: (crypto.randomUUID() + crypto.randomUUID())
            .replaceAll("-", "")
            .slice(0, 64),
          contentBytes: row.bytes ?? 100,
          content: content(`seed ${index}`),
          kind,
          name: kind === "named" ? "Seeded" : null,
          sourceGeneration: document?.generation ?? crypto.randomUUID(),
        };
      }),
    )
    .returning({ id: documentVersionModel.id });
  await database.client
    .update(documentModel)
    .set({ lastHistorySequence: start + rows.length })
    .where(eq(documentModel.id, id));
  return inserted.map(({ id: versionId }) => versionId);
};

describe("automatic history points", () => {
  test("records changed persisted content once and deduplicates repeats", async () => {
    const id = await createDocument();
    expect(await service().captureAutomatic(id)).toBe("unchanged");
    await setContent(id, content("second"));
    expect(await service().captureAutomatic(id)).toBe("created");
    expect(await service().captureAutomatic(id)).toBe("unchanged");
    // A repeated flush of one state, concurrently, still yields one point.
    await setContent(id, content("third"));
    const outcomes = await Promise.all([
      service().captureAutomatic(id),
      service().captureAutomatic(id),
    ]);
    expect(outcomes.toSorted()).toEqual(["created", "unchanged"]);
    const rows = await versions(id);
    expect(rows.map(({ kind }) => kind)).toEqual([
      "baseline",
      "automatic",
      "automatic",
    ]);
    expect(rows.map(({ historySequence }) => historySequence)).toEqual([
      1, 2, 3,
    ]);
    // The pair payload/hash/bytes belongs to the captured state.
    const last = rows.at(-1);
    const snapshot = prepareDocumentSnapshot(content("third"));
    expect(last?.contentHash).toBe(snapshot.contentHash);
    expect(last?.contentBytes).toBe(snapshot.contentBytes);
    expect(last?.content).toEqual(snapshot.content);
    // Returning to an earlier state is a new point, not a duplicate.
    await setContent(id, content("initial"));
    expect(await service().captureAutomatic(id)).toBe("created");
  });

  test("an open without edits records nothing, an unrecorded change after a restart records one", async () => {
    const id = await createDocument();
    expect(await service().captureAutomatic(id, { reason: "opened" })).toBe(
      "unchanged",
    );
    await Bun.sleep(5);
    await setContent(id, content("written before a crash"));
    expect(await service().captureAutomatic(id, { reason: "opened" })).toBe(
      "created",
    );
    // A second process or restart sees the point already there.
    expect(await service().captureAutomatic(id, { reason: "opened" })).toBe(
      "unchanged",
    );
    expect(await versions(id)).toHaveLength(2);
  });

  test("a legacy document gets a truthful baseline, never a point for earlier time", async () => {
    const id = await createDocument();
    await makeLegacy(id);
    expect(await service().captureAutomatic(id)).toBe("baseline");
    expect(await service().captureAutomatic(id)).toBe("unchanged");
    const rows = await versions(id);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.kind).toBe(DocumentVersionKind.BASELINE);
    expect(await service().captureAutomatic(crypto.randomUUID())).toBe(
      "missing",
    );
  });

  test("a room write records the baseline of the replaced content with the write", async () => {
    const id = await createDocument();
    await makeLegacy(id);
    const repository = new DocumentRepository(database.client);
    const [{ generation = "" } = {}] = await database.client
      .select({ generation: documentModel.generation })
      .from(documentModel)
      .where(eq(documentModel.id, id));
    const write = async (text: string) =>
      await repository.saveCollaborationState({
        generation,
        id,
        initialVersion: null,
        ensureBaseline: true,
        state: new Uint8Array([1]),
        content: content(text),
        excerpt: text,
        title: text,
        updatedAt: new Date(),
      });
    expect(await write("after")).toBe("saved");
    expect(await write("after again")).toBe("saved");
    const rows = await versions(id);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.kind).toBe(DocumentVersionKind.BASELINE);
    expect(rows[0]?.content).toEqual(content("initial"));
    const [row] = await database.client
      .select({ content: documentModel.content })
      .from(documentModel)
      .where(eq(documentModel.id, id));
    expect(row?.content).toEqual(content("after again"));
    // A write for a missing document records nothing and says so.
    expect(
      await repository.saveCollaborationState({
        generation,
        id: crypto.randomUUID(),
        initialVersion: null,
        ensureBaseline: true,
        state: null,
        content: content("x"),
        excerpt: "x",
        title: "x",
        updatedAt: new Date(),
      }),
    ).toBe("missing");
  });

  test("a failed capture changes nothing and is not reported as a point", async () => {
    const id = await createDocument();
    await database.client
      .update(documentModel)
      .set({ content: { type: "doc", content: [{ type: "nope" }] } as never })
      .where(eq(documentModel.id, id));
    let error: unknown = null;
    try {
      await service().captureAutomatic(id);
    } catch (caught: unknown) {
      error = caught;
    }
    expect(error).toBeInstanceOf(Error);
    const [row] = await database.client
      .select({ last: documentModel.lastHistorySequence })
      .from(documentModel)
      .where(eq(documentModel.id, id));
    expect(row?.last).toBe(1);
    expect(await versions(id)).toHaveLength(1);
    // A failure after the insert (retention) rolls the point back too.
    await setContent(id, content("valid again"));
    const prune = spyOn(
      DocumentVersionRepository.prototype,
      "pruneAutomatic",
    ).mockRejectedValueOnce(new Error("cleanup failed"));
    let failed = false;
    try {
      await service().captureAutomatic(id);
    } catch {
      failed = true;
    }
    prune.mockRestore();
    expect(failed).toBe(true);
    expect(await versions(id)).toHaveLength(1);
    expect(await service().captureAutomatic(id)).toBe("created");
  });
});

describe("automatic history retention", () => {
  test("keeps the newest 100 automatic and baseline points", async () => {
    const id = await createDocument();
    await seed(
      id,
      Array.from(
        { length: DocumentVersionLimit.AUTOMATIC_COUNT + 4 },
        () => ({}),
      ),
    );
    await setContent(id, content("newest"));
    expect(await service().captureAutomatic(id)).toBe("created");
    const rows = await versions(id);
    expect(rows).toHaveLength(DocumentVersionLimit.AUTOMATIC_COUNT);
    // Oldest go first, newest stays.
    expect(rows.at(-1)?.content).toEqual(content("newest"));
    expect(rows.some(({ kind }) => kind === "baseline")).toBe(false);
  });

  test("drops points older than 30 days and keeps the rest within the byte budget", async () => {
    const id = await createDocument();
    const day = 24 * 60 * 60 * 1000;
    await seed(id, [
      { ageMs: 40 * day },
      { ageMs: 31 * day },
      { ageMs: 29 * day },
    ]);
    await service().captureAutomatic(id);
    expect(
      (await versions(id)).filter(
        ({ createdAt }) => Date.now() - createdAt.getTime() > 30 * day,
      ),
    ).toHaveLength(0);

    const big = await createDocument();
    const each = 1_000_000;
    await seed(
      big,
      Array.from({ length: 60 }, () => ({ bytes: each })),
    );
    await service().captureAutomatic(big);
    const kept = await versions(big);
    const total = kept.reduce((sum, row) => sum + row.contentBytes, 0);
    expect(total).toBeLessThanOrEqual(DocumentVersionLimit.AUTOMATIC_BYTES);
    expect(total).toBeGreaterThan(DocumentVersionLimit.AUTOMATIC_BYTES - each);
    // The oldest big points went; the newest stay.
    expect(kept.filter((row) => row.contentBytes === each)).toHaveLength(52);
  });

  test("never removes named, before-restore or reserved points", async () => {
    const id = await createDocument();
    const day = 24 * 60 * 60 * 1000;
    const [named, beforeRestore, reservedAutomatic, doomed] = await seed(id, [
      { kind: "named", ageMs: 90 * day },
      { kind: "before-restore", ageMs: 90 * day },
      { kind: "automatic", ageMs: 90 * day },
      { kind: "automatic", ageMs: 90 * day },
    ]);
    await database.client.insert(documentVersionReservationModel).values({
      documentId: id,
      versionId: reservedAutomatic ?? "",
      expiresAt: new Date(Date.now() + 60_000),
    });
    // 120 more automatic points push everything old out of the count window.
    await seed(
      id,
      Array.from({ length: 120 }, () => ({ ageMs: 1000 })),
    );
    await setContent(id, content("changed"));
    await service().captureAutomatic(id);
    const remaining = new Set((await versions(id)).map(({ id: row }) => row));
    expect(remaining.has(named ?? "")).toBe(true);
    expect(remaining.has(beforeRestore ?? "")).toBe(true);
    expect(remaining.has(reservedAutomatic ?? "")).toBe(true);
    expect(remaining.has(doomed ?? "")).toBe(false);
    // Once the reservation expires the point is ordinary history again.
    await database.client
      .update(documentVersionReservationModel)
      .set({ expiresAt: new Date(0) })
      .where(eq(documentVersionReservationModel.documentId, id));
    await setContent(id, content("changed again"));
    await service().captureAutomatic(id);
    expect(
      (await versions(id)).some(({ id: row }) => row === reservedAutomatic),
    ).toBe(false);
  });

  test("cleanup runs while a version is read and the read stays consistent", async () => {
    const id = await createDocument();
    const [owner] = await database.client
      .select({ ownerId: documentModel.ownerId })
      .from(documentModel)
      .where(eq(documentModel.id, id));
    await seed(
      id,
      Array.from({ length: 105 }, () => ({})),
    );
    await setContent(id, content("next"));
    const results = await Promise.allSettled([
      service().captureAutomatic(id),
      service().list({
        documentId: id,
        userId: owner?.ownerId ?? "",
        pageSize: 50,
        before: undefined,
      }),
      service().captureAutomatic(id),
    ]);
    expect(results.map(({ status }) => status)).toEqual([
      "fulfilled",
      "fulfilled",
      "fulfilled",
    ]);
    expect(await versions(id)).toHaveLength(
      DocumentVersionLimit.AUTOMATIC_COUNT,
    );
  });
});
