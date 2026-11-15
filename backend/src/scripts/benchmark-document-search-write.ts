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
import { documentModel } from "~/packages/documents/document.model";
import {
  DocumentRepository,
  getDocumentSearchFields,
} from "~/packages/documents/documents";
import { userModel } from "~/packages/users/user.model";

// Cost of the search columns on the room's write (ticket
// full-text-search/02, ADR-0018 budgets). Not part of `bun test`:
// `pnpm --filter @driftless/backend bench:document-search-write`, on the TEST
// database (the package script sets DATABASE_URL to it). For a small document
// and one of about 955 KB of JSON it times `saveCollaborationState` of the
// room's real state: without the search columns (what the room wrote before
// the ticket), with an unchanged text (the room's hash matches: the columns
// are not in the SET), a room's first write (the UPDATE compares with the
// row's hash), a changed text and a changed title alone. The "after" rows
// include the room's own cost of computing the text and hash. Milliseconds
// per call: median and p95.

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

const time = async (runs: number, action: (index: number) => Promise<void>) => {
  const samples: number[] = [];
  for (let index = 0; index < runs; index += 1) {
    const started = performance.now();
    await action(index);
    samples.push(performance.now() - started);
  }
  return `median ${percentile(samples, 0.5).toFixed(2)} ms, p95 ${percentile(samples, 0.95).toFixed(2)} ms (n=${runs})`;
};

// Two actions timed alternately, so a slow moment of the database or of the
// machine lands on both: the difference is what the comparison is for.
const timePair = async (
  runs: number,
  first: () => Promise<void>,
  second: () => Promise<void>,
) => {
  const firstSamples: number[] = [];
  const secondSamples: number[] = [];
  for (let index = 0; index < runs; index += 1) {
    for (const [action, samples] of [
      [first, firstSamples],
      [second, secondSamples],
    ] as const) {
      const started = performance.now();
      await action();
      samples.push(performance.now() - started);
    }
  }
  const median = (samples: number[]) => percentile(samples, 0.5);
  const difference = median(secondSamples) - median(firstSamples);
  return `before median ${median(firstSamples).toFixed(2)} ms, after median ${median(secondSamples).toFixed(2)} ms, difference ${difference.toFixed(2)} ms (${((difference / median(firstSamples)) * 100).toFixed(1)} %) (n=${runs})`;
};

const documents = new DocumentRepository(database.client);

const run = async (label: string, paragraphs: number, runs: number) => {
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
  const user = z
    .object({
      user: z.object({ id: z.guid() }),
      session: z.object({ token: z.string() }),
    })
    .parse(await response.json());

  try {
    const seed = new Y.Doc();
    documentContentToYXmlFragment(
      buildContent(1, "seed"),
      seed.getXmlFragment(COLLABORATION_FRAGMENT_NAME),
    );
    const created = await serverApp.app.request("/documents", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${user.session.token}`,
      },
      body: JSON.stringify({
        state: encodeCollaborationState(Y.encodeStateAsUpdate(seed)),
      }),
    });
    const id = documentResponseValidationSchema.parse(await created.json()).id;
    const [{ generation = "" } = {}] = await database.client
      .select({ generation: documentModel.generation })
      .from(documentModel)
      .where(eq(documentModel.id, id));

    // The room's real state: the Y.Doc of the content, as the room writes it.
    const ydoc = new Y.Doc();
    const stateContent = buildContent(paragraphs, "s");
    documentContentToYXmlFragment(
      stateContent,
      ydoc.getXmlFragment(COLLABORATION_FRAGMENT_NAME),
    );
    const state = Y.encodeStateAsUpdate(ydoc);
    console.log(
      `\n${label}: ${paragraphs} paragraphs, ${(JSON.stringify(stateContent).length / 1000).toFixed(0)} KB of JSON, state ${(state.length / 1000).toFixed(0)} KB`,
    );

    const write = async ({
      content,
      isWritten,
      search,
      title = "t",
    }: {
      content: DocumentContent;
      isWritten?: boolean;
      search: boolean;
      title?: string;
    }) => {
      await documents.saveCollaborationState({
        generation,
        id,
        initialVersion: null,
        state,
        content,
        excerpt: "",
        title,
        updatedAt: new Date(),
        ...(search && {
          search: {
            ...getDocumentSearchFields({ content, title }),
            isWritten: isWritten ?? false,
          },
        }),
      });
    };
    const fixed = buildContent(paragraphs, "fixed-");

    console.log(
      "before (no search columns):",
      await time(runs, () => write({ content: fixed, search: false })),
    );
    // Stores the hash of `fixed`, so the next rows compare against it.
    await write({ content: fixed, search: true });
    console.log(
      "after, text unchanged (room knows the hash):",
      await time(runs, () =>
        write({ content: fixed, isWritten: true, search: true }),
      ),
    );
    console.log(
      "alternating, text unchanged:",
      await timePair(
        runs * 2,
        () => write({ content: fixed, search: false }),
        () => write({ content: fixed, isWritten: true, search: true }),
      ),
    );
    console.log(
      "after, room's first write, text equal to the row's:",
      await time(runs, () => write({ content: fixed, search: true })),
    );
    console.log(
      "after, title changed alone:",
      await time(runs, (index) =>
        write({ content: fixed, search: true, title: `title ${index}` }),
      ),
    );
    console.log(
      "after, text changed:",
      await time(runs, (index) =>
        write({
          content: buildContent(paragraphs, `c${index}-`),
          search: true,
        }),
      ),
    );
    console.log(
      "before, text changed (content only, for reference):",
      await time(runs, (index) =>
        write({
          content: buildContent(paragraphs, `d${index}-`),
          search: false,
        }),
      ),
    );
  } finally {
    await database.client
      .delete(userModel)
      .where(eq(userModel.id, user.user.id));
  }
};

try {
  await run("small", 25, 100);
  await run("large", 7300, 40);
} finally {
  await database.close();
}
