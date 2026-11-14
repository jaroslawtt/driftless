import {
  COLLABORATION_FRAGMENT_NAME,
  type DocumentContent,
  documentContentToYXmlFragment,
  documentResponseValidationSchema,
  encodeCollaborationState,
} from "@shared/index";
import { eq } from "drizzle-orm";
import * as Y from "yjs";
import { z } from "zod";
import { database } from "~/libs/packages/database/database";
import { serverApp } from "~/libs/packages/server-application/server-application";
import { HistoryScheduler } from "~/packages/collaboration/libs/packages/history-scheduler/history-scheduler";
import { documentVersionModel } from "~/packages/document-versions/document-version.model";
import { DocumentVersionRepository } from "~/packages/document-versions/document-version.repository";
import { DocumentVersionService } from "~/packages/document-versions/document-version.service";
import { documentModel } from "~/packages/documents/document.model";
import { DocumentRepository } from "~/packages/documents/documents";
import { userModel } from "~/packages/users/user.model";

// Cost of the automatic history (ticket version-history/03). Not part of
// `bun test`: `pnpm --filter @driftless/backend bench:document-history`, on
// the TEST database (the package script sets DATABASE_URL to it).
// Compares the room's write without and with the baseline step, and times a
// point's capture, its dedupe and the open check, on a small document and
// one near the 1 MiB content limit, plus the scheduler's cost per accepted
// change. Every figure is milliseconds per call: median and p95.

// Run through the package script: it points DATABASE_URL at the test database
// before any module reads the config, and the script refuses anything else.
if (!process.env["DATABASE_URL"]?.endsWith("_test"))
  throw new Error("DATABASE_URL must name a database ending in _test");

const PARAGRAPH =
  "The quick brown fox jumps over the lazy dog while the editor keeps ";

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
const time = async (
  runs: number,
  action: (index: number) => Promise<unknown>,
) => {
  const samples: number[] = [];
  for (let index = 0; index < runs; index += 1) {
    const started = performance.now();
    await action(index);
    samples.push(performance.now() - started);
  }
  return `median ${percentile(samples, 0.5).toFixed(2)} ms, p95 ${percentile(samples, 0.95).toFixed(2)} ms (n=${runs})`;
};

const signUp = async () => {
  const response = await serverApp.app.request("/auth/sign-up", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      fullName: "Bench",
      email: `bench-${crypto.randomUUID()}@example.com`,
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

const documents = new DocumentRepository(database.client);
const service = new DocumentVersionService(
  new DocumentVersionRepository(database.client),
);

const run = async (label: string, paragraphs: number, runs: number) => {
  const user = await signUp();
  try {
    const ydoc = new Y.Doc();
    documentContentToYXmlFragment(
      buildContent(1, "seed"),
      ydoc.getXmlFragment(COLLABORATION_FRAGMENT_NAME),
    );
    const created = await serverApp.app.request("/documents", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${user.session.token}`,
      },
      body: JSON.stringify({
        state: encodeCollaborationState(Y.encodeStateAsUpdate(ydoc)),
      }),
    });
    const id = documentResponseValidationSchema.parse(await created.json()).id;
    const size = JSON.stringify(buildContent(paragraphs, "0")).length;
    console.log(
      `\n${label}: ${paragraphs} paragraphs, ${(size / 1000).toFixed(0)} KB of JSON`,
    );

    const [{ generation = "" } = {}] = await database.client
      .select({ generation: documentModel.generation })
      .from(documentModel)
      .where(eq(documentModel.id, id));
    const write = async (index: number, ensureBaseline: boolean) => {
      const content = buildContent(paragraphs, `w${index}-`);
      return await documents.saveCollaborationState({
        generation,
        id,
        initialVersion: null,
        ensureBaseline,
        state: new Uint8Array(8),
        content,
        excerpt: "",
        title: "t",
        updatedAt: new Date(),
      });
    };
    console.log(
      "room write, before (no baseline step):",
      await time(runs, (i) => write(i, false)),
    );
    console.log(
      "room write, after, document with history:",
      await time(runs, (i) => write(i, true)),
    );
    await database.client
      .update(documentModel)
      .set({ lastHistorySequence: 0 })
      .where(eq(documentModel.id, id));
    await database.client
      .delete(documentVersionModel)
      .where(eq(documentVersionModel.documentId, id));
    console.log(
      "room write, first write of a legacy document (baseline):",
      await time(1, (i) => write(i, true)),
    );

    console.log(
      "point: changed content (hash, insert, retention):",
      await time(runs, async (index) => {
        await database.client
          .update(documentModel)
          .set({
            content: buildContent(paragraphs, `p${index}-`),
            updatedAt: new Date(),
          })
          .where(eq(documentModel.id, id));
        return await service.captureAutomatic(id);
      }),
    );
    console.log(
      "point: same content again (dedupe, nothing written):",
      await time(runs, () => service.captureAutomatic(id)),
    );
    console.log(
      "open check, no changes since the last point:",
      await time(runs, () =>
        service.captureAutomatic(id, { reason: "opened" }),
      ),
    );
    const [stored] = await database.client
      .select({ count: documentModel.lastHistorySequence })
      .from(documentModel)
      .where(eq(documentModel.id, id));
    console.log(`history sequence after the run: ${stored?.count}`);
  } finally {
    await database.client
      .delete(userModel)
      .where(eq(userModel.id, user.user.id));
  }
};

const schedulerCost = () => {
  const scheduler = new HistoryScheduler({
    capture: async () => {},
    timing: {
      idleDelay: 30_000,
      maxAttempts: 5,
      maxDelay: 300_000,
      retryDelay: 30_000,
    },
  });
  const calls = 200_000;
  const started = performance.now();
  for (let index = 0; index < calls; index += 1)
    scheduler.noteChange(`doc-${index % 50}`);
  const elapsed = performance.now() - started;
  scheduler.stop();
  console.log(
    `\nscheduler: ${((elapsed / calls) * 1000).toFixed(2)} us per accepted change over 50 documents (${calls} calls)`,
  );
};

await run("small document", 20, 100);
await run("large document", 7300, 20);
schedulerCost();
process.exit(0);
