import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  COLLABORATION_FRAGMENT_NAME,
  type DocumentContent,
  documentContentToYXmlFragment,
  documentResponseValidationSchema,
  encodeCollaborationState,
} from "@shared/index";
import { eq, like } from "drizzle-orm";
import postgres from "postgres";
import * as Y from "yjs";
import { z } from "zod";
import { config } from "~/libs/packages/config/config";
import { database } from "~/libs/packages/database/database";
import { serverApp } from "~/libs/packages/server-application/server-application";
import { documentAttachmentModel } from "~/packages/document-attachments/document-attachment.model";
import { DocumentAttachmentRepository } from "~/packages/document-attachments/document-attachment.repository";
import { AttachmentSweepRule } from "~/packages/document-attachments/libs/constants/constants";
import { LocalDiskAttachmentStorage } from "~/packages/document-attachments/libs/packages/attachment-storage/attachment-storage";
import { AttachmentSweeper } from "~/packages/document-attachments/libs/packages/attachment-sweeper/attachment-sweeper";
import { documentModel } from "~/packages/documents/document.model";
import { DocumentRepository } from "~/packages/documents/documents";
import { userModel } from "~/packages/users/user.model";

// Cost of the attachment sweeper (ticket attachments/06, ADR-0022 decision 6).
// Not part of `bun test`: `pnpm --filter @driftless/backend
// bench:document-attachments`, on the TEST database (the package script sets
// DATABASE_URL to it; export TEST_DATABASE_URL first). Seeds 5 000 attachments
// (8 days old, files in a temporary directory of its own) in 500 documents,
// half of them named by their document's content; one of the documents is a
// 955 KB one whose room writes all the time. Measures a full run (pass 1 takes
// the 2 500 rows nothing names, pass 2 the 500 files with no row, pass 3 100
// temporary files) and the room's write alone and during the run. Rows carry
// the run label in the owner's email and are deleted at the end. The run takes
// advisory lock 5005004, the lock of the sweeper's tests, so it never sweeps
// while a test seeds old rows. Every figure is milliseconds.

if (!process.env["DATABASE_URL"]?.endsWith("_test"))
  throw new Error("DATABASE_URL must name a database ending in _test");

const LABEL = `bench-attachments-${crypto.randomUUID().slice(0, 8)}`;
const DOCUMENTS = 500;
const PER_DOCUMENT = 10;
const DAY = 86_400_000;
const PARAGRAPH =
  "The quick brown fox jumps over the lazy dog while the editor keeps ";
const BIG_PARAGRAPHS = 7300;

const buildContent = (
  paragraphs: number,
  salt: string,
  attachmentIds: string[] = [],
): DocumentContent => ({
  type: "doc",
  content: [
    ...Array.from({ length: paragraphs }, (_, index) => ({
      type: "paragraph" as const,
      content: [{ type: "text" as const, text: `${PARAGRAPH}${salt}${index}` }],
    })),
    ...attachmentIds.map((attachmentId) => ({
      type: "image" as const,
      attrs: { alt: "", attachmentId },
    })),
  ],
});

const percentile = (values: number[], fraction: number): number => {
  const sorted = values.toSorted((a, b) => a - b);

  return (
    sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))] ??
    0
  );
};

const summarize = (samples: number[]): string =>
  `median ${percentile(samples, 0.5).toFixed(2)} ms, p95 ${percentile(samples, 0.95).toFixed(2)} ms, max ${Math.max(...samples).toFixed(2)} ms (n=${samples.length})`;

const timed = async (action: () => Promise<unknown>): Promise<number> => {
  const started = performance.now();

  await action();

  return performance.now() - started;
};

const signUp = async (): Promise<{ id: string; token: string }> => {
  const response = await serverApp.app.request("/auth/sign-up", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      fullName: "Bench",
      email: `${LABEL}@example.com`,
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

  return { id: body.user.id, token: body.session.token };
};

const lockConnection = postgres(config.database.url, {
  max: 1,
  onnotice: () => {},
});
const directory = await mkdtemp(join(tmpdir(), "driftless-bench-attachments-"));

try {
  await lockConnection`SELECT pg_advisory_lock(5005004)`;

  const storage = new LocalDiskAttachmentStorage({ directory });
  const documents = new DocumentRepository(database.client);
  const owner = await signUp();
  const old = new Date(Date.now() - 8 * DAY);

  // The big document is made through the API, as a user's would be.
  const bigDoc = new Y.Doc();

  documentContentToYXmlFragment(
    buildContent(1, "seed"),
    bigDoc.getXmlFragment(COLLABORATION_FRAGMENT_NAME),
  );

  const created = await serverApp.app.request("/documents", {
    method: "POST",
    headers: {
      authorization: `Bearer ${owner.token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      state: encodeCollaborationState(Y.encodeStateAsUpdate(bigDoc)),
    }),
  });
  const bigId = documentResponseValidationSchema.parse(await created.json()).id;
  const [bigRow] = await database.client
    .select({ generation: documentModel.generation })
    .from(documentModel)
    .where(eq(documentModel.id, bigId));
  const generation = bigRow?.generation ?? "";

  const documentIds = [bigId];

  for (let index = 1; index < DOCUMENTS; index += 1) {
    const [row] = await database.client
      .insert(documentModel)
      .values({
        ownerId: owner.id,
        title: `bench ${index}`,
        content: buildContent(1, `d${index}-`),
      })
      .returning({ id: documentModel.id });

    documentIds.push(row?.id ?? "");
  }

  console.log(`seeding ${DOCUMENTS * PER_DOCUMENT} attachments ...`);

  const rows: (typeof documentAttachmentModel.$inferInsert)[] = [];
  const referencedBy = new Map<string, string[]>();

  for (const documentId of documentIds) {
    for (let index = 0; index < PER_DOCUMENT; index += 1) {
      const id = crypto.randomUUID();
      const key = crypto.randomUUID();
      const staged = await storage.write(
        key,
        new Response("bench").body ?? new ReadableStream(),
        { maxBytes: 100 },
      );

      await staged.commit();
      rows.push({
        id,
        documentId,
        name: "bench.bin",
        contentType: "application/octet-stream",
        kind: "file",
        sizeBytes: 5,
        sha256: "0".repeat(64),
        storageKey: key,
        createdAt: old,
      });

      if (index % 2 === 0) {
        referencedBy.set(documentId, [
          ...(referencedBy.get(documentId) ?? []),
          id,
        ]);
      }
    }
  }

  for (let from = 0; from < rows.length; from += 500) {
    await database.client
      .insert(documentAttachmentModel)
      .values(rows.slice(from, from + 500));
  }

  for (const [documentId, ids] of referencedBy) {
    if (documentId === bigId) continue;

    await database.client
      .update(documentModel)
      .set({ content: buildContent(1, "ref", ids) })
      .where(eq(documentModel.id, documentId));
  }

  // 500 files with no row, 100 temporary files, all two days old.
  const twoDaysAgo = new Date(Date.now() - 2 * DAY);
  const { utimes, writeFile, mkdir } = await import("node:fs/promises");

  for (let index = 0; index < 500; index += 1) {
    const key = crypto.randomUUID();
    const staged = await storage.write(
      key,
      new Response("lost").body ?? new ReadableStream(),
      { maxBytes: 100 },
    );

    await staged.commit();
    await utimes(
      join(directory, key.slice(0, 2), key.slice(2, 4), key),
      twoDaysAgo,
      twoDaysAgo,
    );
  }

  await mkdir(join(directory, "tmp"), { recursive: true });

  for (let index = 0; index < 100; index += 1) {
    const path = join(directory, "tmp", crypto.randomUUID());

    await writeFile(path, "partial");
    await utimes(path, twoDaysAgo, twoDaysAgo);
  }

  // The big document's content names its referenced attachments too.
  const bigContent = buildContent(
    BIG_PARAGRAPHS,
    "w-",
    referencedBy.get(bigId) ?? [],
  );
  const roomWrite = async (index: number): Promise<void> => {
    await documents.saveCollaborationState({
      generation,
      id: bigId,
      initialVersion: null,
      ensureBaseline: false,
      state: new Uint8Array(8),
      content: bigContent,
      excerpt: "",
      title: `t${index}`,
      updatedAt: new Date(),
    });
  };

  const alone: number[] = [];

  for (let run = 0; run < 20; run += 1) {
    alone.push(await timed(async () => await roomWrite(run)));
  }

  const sweeper = new AttachmentSweeper({
    batchSize: AttachmentSweepRule.BATCH_SIZE,
    interval: AttachmentSweepRule.INTERVAL,
    orphanAfter: AttachmentSweepRule.ORPHAN_AFTER,
    repository: new DocumentAttachmentRepository(database.client),
    storage,
    unreferencedAfter: AttachmentSweepRule.UNREFERENCED_AFTER,
  });
  const during: number[] = [];
  let running = true;
  const roomLoop = (async () => {
    let run = 100;

    while (running) {
      during.push(await timed(async () => await roomWrite(run)));
      run += 1;
    }
  })();
  const started = performance.now();
  const result = await sweeper.sweep();
  const elapsed = performance.now() - started;

  running = false;
  await roomLoop;

  const left = await database.client
    .select({ id: documentAttachmentModel.id })
    .from(documentAttachmentModel)
    .where(eq(documentAttachmentModel.documentId, bigId));

  console.log(
    `\nsweep of ${DOCUMENTS * PER_DOCUMENT} attachments in ${DOCUMENTS} documents: ${elapsed.toFixed(0)} ms`,
    result,
  );
  console.log(`big document keeps ${left.length} of ${PER_DOCUMENT} rows`);
  console.log(
    `room write of ${BIG_PARAGRAPHS} paragraphs, alone:        ${summarize(alone)}`,
  );
  console.log(
    `room write of ${BIG_PARAGRAPHS} paragraphs, during a run: ${summarize(during)}`,
  );
} finally {
  await database.client
    .delete(userModel)
    .where(like(userModel.email, `${LABEL}%`));
  await rm(directory, { force: true, recursive: true });
  await lockConnection`SELECT pg_advisory_unlock(5005004)`;
  await lockConnection.end();
  await database.close();
}
