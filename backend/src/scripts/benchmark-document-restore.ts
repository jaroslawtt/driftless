import {
  COLLABORATION_FRAGMENT_NAME,
  type DocumentContent,
  documentContentToYXmlFragment,
  documentResponseValidationSchema,
  DocumentVersionLimit,
  encodeCollaborationState,
} from "@shared/index";
import { eq, sql } from "drizzle-orm";
import * as Y from "yjs";
import { z } from "zod";
import { database } from "~/libs/packages/database/database";
import { serverApp } from "~/libs/packages/server-application/server-application";
import {
  COLLABORATION_ROOM_LIMITS,
  YJS_ROOM_LIMITS,
} from "~/packages/collaboration/libs/constants/constants";
import { CollaborationRoomRegistry } from "~/packages/collaboration/libs/packages/room-registry/room-registry";
import { YjsProtocol } from "~/packages/collaboration/libs/packages/yjs-protocol/yjs-protocol";
import { documentVersionModel } from "~/packages/document-versions/document-version.model";
import { DocumentVersionRepository } from "~/packages/document-versions/document-version.repository";
import { DocumentVersionService } from "~/packages/document-versions/document-version.service";
import { documentModel } from "~/packages/documents/document.model";
import { DocumentRepository } from "~/packages/documents/documents";
import { userModel } from "~/packages/users/user.model";

// Volume and time of history and restore at the ADR-0017 limits (ticket
// version-history/07). Not part of `bun test`:
// `pnpm --filter @driftless/backend bench:document-restore`, on the TEST
// database (the package script sets DATABASE_URL to it). For a small and a
// large document (near the 1 MiB content limit) it fills the history to its
// limits — 50 named, 100 automatic, then before-restore points by restoring
// — and reports the stored bytes against the 100 MiB protected and 50 MiB
// automatic budgets, plus the time of a point's capture, of a list page, of a
// version read and of a restore (preparation and confirmation) with the
// history full. A restore runs with no connected client: the cost of the
// replacement itself, not of closing sockets. Times are milliseconds per
// call: median and p95.

if (!process.env["DATABASE_URL"]?.endsWith("_test"))
  throw new Error("DATABASE_URL must name a database ending in _test");

const PARAGRAPH =
  "The quick brown fox jumps over the lazy dog while the editor keeps ";
const MEBIBYTE = 1024 * 1024;
const isQuick = process.argv.includes("--quick");

const buildContent = (paragraphs: number, salt: string): DocumentContent => ({
  type: "doc",
  content: Array.from({ length: paragraphs }, (_, index) => ({
    type: "paragraph" as const,
    content: [{ type: "text" as const, text: `${PARAGRAPH}${salt}${index}` }],
  })),
});

const percentile = (values: number[], fraction: number): number => {
  const sorted = values.toSorted((a, b) => a - b);
  return (
    sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))] ??
    0
  );
};

const summarize = (samples: number[]): string =>
  `median ${percentile(samples, 0.5).toFixed(1)} ms, p95 ${percentile(samples, 0.95).toFixed(1)} ms (n=${samples.length})`;

const timed = async <T>(
  samples: number[],
  action: () => Promise<T>,
): Promise<T> => {
  const started = performance.now();
  const result = await action();
  samples.push(performance.now() - started);
  return result;
};

const documents = new DocumentRepository(database.client);
const registry = new CollaborationRoomRegistry({
  documentRepository: documents,
  limits: COLLABORATION_ROOM_LIMITS,
  protocols: [new YjsProtocol(YJS_ROOM_LIMITS)],
  sessionRepository: { findValidTokenHashes: async () => new Set<string>() },
  timing: {
    closeDelay: 60_000,
    saveDelay: 30_000,
    saveMaxDelay: 60_000,
    sessionCheckInterval: 60_000,
  },
});
const service = new DocumentVersionService(
  new DocumentVersionRepository(database.client),
  { restoreEnabled: true },
);

service.setLiveDocumentSource(registry);
service.setRestoreCoordinator(registry);

const signUp = async () => {
  const response = await serverApp.app.request("/auth/sign-up", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      fullName: "Bench",
      email: `bench-restore-${crypto.randomUUID()}@example.com`,
      password: "lovelace1",
      hasAcceptedTerms: true,
    }),
  });
  return z
    .object({
      user: z.object({ id: z.guid() }),
      session: z.object({ token: z.string() }),
    })
    .parse(await response.json());
};

const setContent = async (id: string, content: DocumentContent) => {
  await database.client
    .update(documentModel)
    .set({ content, updatedAt: new Date() })
    .where(eq(documentModel.id, id));
};

const report = async (id: string) => {
  const rows = await database.client
    .select({
      kind: documentVersionModel.kind,
      count: sql<number>`count(*)::int`,
      bytes: sql<number>`coalesce(sum(${documentVersionModel.contentBytes}), 0)::bigint`,
      stored: sql<number>`coalesce(sum(pg_column_size(${documentVersionModel.content})), 0)::bigint`,
    })
    .from(documentVersionModel)
    .where(eq(documentVersionModel.documentId, id))
    .groupBy(documentVersionModel.kind);
  const byKind = new Map(rows.map((row) => [row.kind, row]));
  const mebibytes = (value: number) => (Number(value) / MEBIBYTE).toFixed(1);
  for (const kind of ["baseline", "automatic", "named", "before-restore"]) {
    const row = byKind.get(kind as never);
    console.log(
      `  ${kind}: ${row?.count ?? 0} points, ${mebibytes(row?.bytes ?? 0)} MiB of JSON, ${mebibytes(row?.stored ?? 0)} MiB stored (jsonb, TOAST-compressed)`,
    );
  }
  const protectedBytes =
    Number(byKind.get("named")?.bytes ?? 0) +
    Number(byKind.get("before-restore")?.bytes ?? 0);
  const automaticBytes =
    Number(byKind.get("automatic")?.bytes ?? 0) +
    Number(byKind.get("baseline")?.bytes ?? 0);
  console.log(
    `  protected (named + before-restore): ${mebibytes(protectedBytes)} of ${DocumentVersionLimit.PROTECTED_BYTES / MEBIBYTE} MiB; automatic + baseline: ${mebibytes(automaticBytes)} of ${DocumentVersionLimit.AUTOMATIC_BYTES / MEBIBYTE} MiB`,
  );
};

const run = async (label: string, paragraphs: number) => {
  const user = await signUp();
  const accessed = (id: string) => ({ documentId: id, userId: user.user.id });
  try {
    const doc = new Y.Doc();
    documentContentToYXmlFragment(
      buildContent(paragraphs, "seed-"),
      doc.getXmlFragment(COLLABORATION_FRAGMENT_NAME),
    );
    const created = await serverApp.app.request("/documents", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${user.session.token}`,
      },
      body: JSON.stringify({
        state: encodeCollaborationState(Y.encodeStateAsUpdate(doc)),
      }),
    });
    const id = documentResponseValidationSchema.parse(await created.json()).id;
    const size = JSON.stringify(buildContent(paragraphs, "seed-")).length;
    console.log(
      `\n${label}: ${paragraphs} paragraphs, ${(size / 1000).toFixed(0)} KB of JSON`,
    );

    // Two distinguishable named versions to restore between, then the rest
    // of the 50 named points.
    const named: string[] = [];
    for (let index = 0; index < DocumentVersionLimit.NAMED_COUNT; index += 1) {
      if (index < 2)
        await setContent(id, buildContent(paragraphs, `n${index}-`));
      const result = await service.create({
        ...accessed(id),
        payload: { name: `Named ${index}` },
      });
      named.push(result.version.id);
    }
    const automaticSamples: number[] = [];
    const automaticRuns = isQuick ? 20 : DocumentVersionLimit.AUTOMATIC_COUNT;
    for (let index = 0; index < automaticRuns; index += 1) {
      await setContent(id, buildContent(paragraphs, `a${index}-`));
      await timed(automaticSamples, () => service.captureAutomatic(id));
    }
    console.log(
      `history after ${DocumentVersionLimit.NAMED_COUNT} named and ${automaticRuns} automatic points:`,
    );
    await report(id);
    console.log(
      "point capture while the history is full (hash, insert, prune):",
      summarize(automaticSamples),
    );

    const listSamples: number[] = [];
    const readSamples: number[] = [];
    for (let index = 0; index < 20; index += 1) {
      await timed(listSamples, () =>
        service.list({ ...accessed(id), pageSize: 20 }),
      );
      await timed(readSamples, () =>
        service.find({ ...accessed(id), versionId: named[index % 2] ?? "" }),
      );
    }
    console.log("list page of 20 (metadata):", summarize(listSamples));
    console.log("read one version (content):", summarize(readSamples));

    // Restore alternately to the two named versions, so that each one
    // replaces the other and writes a before-restore point, up to that
    // kind's own limit.
    const prepareSamples: number[] = [];
    const restoreSamples: number[] = [];
    const restores = isQuick ? 6 : DocumentVersionLimit.BEFORE_RESTORE_COUNT;
    for (let index = 0; index < restores; index += 1) {
      const preparation = await timed(prepareSamples, () =>
        service.prepareRestore(accessed(id)),
      );
      await timed(restoreSamples, () =>
        service.restore({
          ...accessed(id),
          versionId: named[index % 2] ?? "",
          payload: {
            token: preparation.token,
            operationId: crypto.randomUUID(),
          },
        }),
      );
    }
    console.log(
      `restore preparation (flush, read, token), ${restores} restores:`,
      summarize(prepareSamples),
    );
    console.log(
      "restore confirmation (safeguard + replacement in one transaction):",
      summarize(restoreSamples),
    );
    console.log("history after the restores:");
    await report(id);
    if (!isQuick) {
      const preparation = await service.prepareRestore(accessed(id));
      const outcome = await service
        .restore({
          ...accessed(id),
          versionId: named[0] ?? "",
          payload: {
            token: preparation.token,
            operationId: crypto.randomUUID(),
          },
        })
        .then(
          () => "restored (limit not reached)",
          (error: unknown) =>
            error instanceof Error ? `refused: ${error.message}` : "refused",
        );
      console.log(
        `restore number ${restores + 1} with ${DocumentVersionLimit.BEFORE_RESTORE_COUNT} before-restore points:`,
        outcome,
      );
    }
  } finally {
    await database.client
      .delete(userModel)
      .where(eq(userModel.id, user.user.id));
  }
};

await run("small document", 20);
await run("large document", 7300);
await registry.closeAll();
process.exit(0);
