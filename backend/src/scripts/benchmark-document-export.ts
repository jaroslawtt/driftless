import { rm } from "node:fs/promises";
import { join } from "node:path";
import { type DocumentContent } from "@shared/index";
import { eq, like, sql } from "drizzle-orm";
import { config } from "~/libs/packages/config/config";
import { database } from "~/libs/packages/database/database";
import { serverApp } from "~/libs/packages/server-application/server-application";
import { documentAttachmentModel } from "~/packages/document-attachments/document-attachment.model";
import { attachmentStorage } from "~/packages/document-attachments/document-attachments";
import { documentModel } from "~/packages/documents/document.model";
import { DocumentRepository } from "~/packages/documents/documents";
import { spaceFolderModel } from "~/packages/spaces/space-folder.model";
import { spaceModel } from "~/packages/spaces/space.model";
import { userModel } from "~/packages/users/user.model";

// Cost of the set export (ADR-0025, decision 6; ticket export-import/04). Not
// part of `bun test`: `pnpm --filter @driftless/backend bench:document-export`,
// on the TEST database with an ATTACHMENTS_DIR of its own that the package
// script makes and this script removes. One user with DOCUMENTS documents in
// every state and place (spaces, folders, Archive, Trash), ATTACHED of them with
// a 64 KiB file, and the whole account exported as one zip through the real
// route:
//  1. the time to the first byte and to the last, the archive's size and entry
//     count (checked with `unzip -t`), and the process's resident memory
//     before and at its peak while the stream is read;
//  2. the latency of the room's ordinary write (`saveCollaborationState`)
//     alone and while the export runs, which must not wait for it.
// The script's user carries the email prefix `bench-document-export-<run>-`
// and is the only row it deletes (everything else goes by cascade).

if (!process.env["DATABASE_URL"]?.endsWith("_test"))
  throw new Error("DATABASE_URL must name a database ending in _test");

if (!config.attachments.dir.includes("bench"))
  throw new Error(
    "ATTACHMENTS_DIR must be a directory made for this run (its path names bench)",
  );

const RUN = crypto.randomUUID().slice(0, 8);
const PREFIX = `bench-document-export-${RUN}-`;
const DOCUMENTS = 2000;
const ATTACHED = 500;
const FILE_BYTES = 64 * 1024;
const SPACES = 5;
const FOLDERS = 2;
const BYTES_PER_MIB = 1024 * 1024;

const percentile = (values: number[], fraction: number): number => {
  const sorted = values.toSorted((a, b) => a - b);

  return (
    sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))] ??
    0
  );
};

const summary = (samples: number[]): string =>
  `median ${percentile(samples, 0.5).toFixed(1)} ms, p95 ${percentile(samples, 0.95).toFixed(1)} ms, max ${Math.max(...samples).toFixed(1)} ms (n=${samples.length})`;

const timed = async (action: () => Promise<unknown>): Promise<number> => {
  const started = performance.now();
  await action();

  return performance.now() - started;
};

const paragraphs = (index: number): DocumentContent["content"] => [
  {
    type: "heading",
    attrs: { level: 1 },
    content: [{ type: "text", text: `Bench ${index}` }],
  },
  ...Array.from({ length: 5 }, (_, line) => ({
    type: "paragraph" as const,
    content: [
      {
        type: "text" as const,
        text: `Line ${line} of a bench document, long enough to be about three kilobytes of text in all. `.repeat(
          8,
        ),
      },
    ],
  })),
];

const insertSetup = async (
  ownerId: string,
): Promise<{ attached: number; target: string }> => {
  const spaces = await database.client
    .insert(spaceModel)
    .values(
      Array.from({ length: SPACES }, (_, index) => ({
        name: `Space ${index}`,
        ownerId,
      })),
    )
    .returning({ id: spaceModel.id });
  const folders = await database.client
    .insert(spaceFolderModel)
    .values(
      spaces.flatMap(({ id }) =>
        Array.from({ length: FOLDERS }, (_, index) => ({
          name: `Folder ${index}`,
          spaceId: id,
        })),
      ),
    )
    .returning({ id: spaceFolderModel.id, spaceId: spaceFolderModel.spaceId });
  const ids: string[] = [];

  for (let start = 0; start < DOCUMENTS; start += 250) {
    const batch = await database.client
      .insert(documentModel)
      .values(
        Array.from(
          { length: Math.min(250, DOCUMENTS - start) },
          (_, offset) => {
            const index = start + offset;
            const folder =
              index % 3 === 0 ? folders[index % folders.length] : undefined;
            const space =
              folder === undefined
                ? index % 3 === 1
                  ? spaces[index % spaces.length]
                  : undefined
                : { id: folder.spaceId };

            return {
              ownerId,
              title: `Bench ${index}`,
              content: { type: "doc" as const, content: paragraphs(index) },
              spaceId: space?.id ?? null,
              folderId: folder?.id ?? null,
              archivedAt: index % 10 === 7 ? new Date() : null,
              trashedAt: index % 20 === 9 ? new Date() : null,
            };
          },
        ),
      )
      .returning({ id: documentModel.id });

    ids.push(...batch.map(({ id }) => id));
  }

  let attached = 0;

  for (const documentId of ids.slice(0, ATTACHED)) {
    const storageKey = crypto.randomUUID();
    const bytes = new Uint8Array(FILE_BYTES).fill(attached % 251);
    const staged = await attachmentStorage.write(
      storageKey,
      new Response(bytes).body ?? new ReadableStream(),
      { maxBytes: FILE_BYTES + 1 },
    );

    await staged.commit();

    const [row] = await database.client
      .insert(documentAttachmentModel)
      .values({
        documentId,
        uploaderId: ownerId,
        name: `file-${attached}.bin`,
        contentType: "application/octet-stream",
        kind: "file",
        sizeBytes: FILE_BYTES,
        sha256: "0".repeat(64),
        storageKey,
      })
      .returning({ id: documentAttachmentModel.id });

    if (row === undefined) throw new Error("No attachment row.");

    await database.client
      .update(documentModel)
      .set({
        content: {
          type: "doc",
          content: [
            ...paragraphs(attached),
            {
              type: "file",
              attrs: {
                attachmentId: row.id,
                name: `file-${attached}.bin`,
                size: FILE_BYTES,
              },
            },
          ],
        },
      })
      .where(eq(documentModel.id, documentId));
    attached += 1;
  }

  const target = ids[DOCUMENTS - 1];

  if (target === undefined) throw new Error("No documents.");

  return { attached, target };
};

// A session for a user the script inserted: the real sign-in needs the
// password's hash, so the session row is made through the service.
const signInToken = async (userId: string): Promise<string> => {
  const { sessionService } = await import("~/packages/sessions/sessions");
  const session = await sessionService.create(userId);

  return session.token;
};

type ExportRun = {
  firstByteMs: number;
  peakRssMiB: number;
  size: number;
  totalMs: number;
};

// Reads the account export to a file, sampling the resident memory.
const exportAccount = async (
  token: string,
  path: string,
): Promise<ExportRun> => {
  let peak = process.memoryUsage().rss;
  const sampler = setInterval(() => {
    peak = Math.max(peak, process.memoryUsage().rss);
  }, 20);
  const started = performance.now();

  try {
    const response = await serverApp.app.request(
      "/documents/export?scope=account&format=markdown",
      { headers: { authorization: `Bearer ${token}` } },
    );

    if (response.status !== 200 || response.body === null)
      throw new Error(`Export ${response.status}`);

    const writer = Bun.file(path).writer();
    const reader = response.body.getReader();
    let firstByteMs = 0;
    let size = 0;

    for (;;) {
      const { done, value } = await reader.read();

      if (done) break;

      if (firstByteMs === 0) firstByteMs = performance.now() - started;

      size += value.byteLength;
      writer.write(value);
    }

    await writer.end();

    return {
      firstByteMs,
      peakRssMiB: peak / BYTES_PER_MIB,
      size,
      totalMs: performance.now() - started,
    };
  } finally {
    clearInterval(sampler);
  }
};

const run = async (): Promise<void> => {
  const [owner] = await database.client
    .insert(userModel)
    .values({
      email: `${PREFIX}owner@example.com`,
      fullName: "Bench",
      passwordHash: "not-a-hash",
    })
    .returning({ id: userModel.id });

  if (owner === undefined) throw new Error("No owner.");

  const { attached, target } = await insertSetup(owner.id);

  await database.client.execute(sql`analyze documents, document_attachments`);

  const token = await signInToken(owner.id);
  const path = join(config.attachments.dir, "bench-export.zip");

  console.log(
    `\n${DOCUMENTS} documents (${SPACES} spaces x ${FOLDERS} folders, some archived and in Trash), ${attached} with a ${FILE_BYTES / 1024} KiB file`,
  );

  const rssBefore = process.memoryUsage().rss / BYTES_PER_MIB;
  const alone = await exportAccount(token, path);
  const check = Bun.spawnSync(["unzip", "-t", path]);
  const entries = Bun.spawnSync(["unzip", "-Z1", path]).stdout.toString();

  console.log(
    `account export: first byte ${alone.firstByteMs.toFixed(0)} ms, whole ${alone.totalMs.toFixed(0)} ms, ${(alone.size / BYTES_PER_MIB).toFixed(1)} MiB, ${entries.trim().split("\n").length} entries, unzip -t exit ${check.exitCode}`,
  );
  console.log(
    `process memory (RSS) before ${rssBefore.toFixed(0)} MiB, peak while reading ${alone.peakRssMiB.toFixed(0)} MiB (client and server share the process; the client writes to disk)`,
  );

  // The room's write alone and during an export.
  const documents = new DocumentRepository(database.client);
  const [{ generation = "" } = {}] = await database.client
    .select({ generation: documentModel.generation })
    .from(documentModel)
    .where(eq(documentModel.id, target));
  const save = async (): Promise<void> => {
    await documents.saveCollaborationState({
      content: { type: "doc", content: paragraphs(0) },
      excerpt: "",
      generation,
      id: target,
      initialVersion: null,
      state: new Uint8Array([1, 2, 3]),
      title: "Bench",
      updatedAt: new Date(),
    });
  };
  const roomAlone: number[] = [];

  for (let index = 0; index < 200; index += 1) {
    roomAlone.push(await timed(save));
  }

  const roomDuring: number[] = [];
  let isExporting = true;
  const writer = (async () => {
    while (isExporting) {
      roomDuring.push(await timed(save));
    }
  })();
  const during = await exportAccount(token, path);

  isExporting = false;
  await writer;

  console.log(`room write alone: ${summary(roomAlone)}`);
  console.log(
    `room write during the export (${during.totalMs.toFixed(0)} ms): ${summary(roomDuring)}`,
  );
};

try {
  await run();
} finally {
  await database.client
    .delete(userModel)
    .where(like(userModel.email, `${PREFIX}%`));
  await database.close();
  await rm(config.attachments.dir, { recursive: true, force: true });
}
