import {
  COLLABORATION_FRAGMENT_NAME,
  COLLABORATION_PROTOCOL_VERSION,
  collaborationTicketResponseValidationSchema,
  CollaborationYjsMessageType,
  type DocumentContent,
  documentContentToYXmlFragment,
  documentResponseValidationSchema,
  encodeCollaborationState,
  getDocumentSchemaVersion,
} from "@shared/index";
import { eq, like } from "drizzle-orm";
import * as decoding from "lib0/decoding";
import { WebsocketProvider } from "y-websocket";
import * as Y from "yjs";
import { z } from "zod";
import { config } from "~/libs/packages/config/config";
import { database } from "~/libs/packages/database/database";
import { serverApp } from "~/libs/packages/server-application/server-application";
import { documentCommentThreadModel } from "~/packages/document-comments/document-comment-thread.model";
import { documentCommentModel } from "~/packages/document-comments/document-comment.model";
import { documentModel } from "~/packages/documents/document.model";
import { DocumentRepository } from "~/packages/documents/documents";
import { userModel } from "~/packages/users/user.model";

// Cost of the comments (ticket comments/06, budgets of ADR-0019). Not part of
// `bun test`: `pnpm --filter @driftless/backend bench:document-comments`, on
// the TEST database (the package script sets DATABASE_URL to it). Measures
// the list of 200 open threads (long texts, 99 replies in some), a comment
// written while the room writes a 955 KB document (and the room's write while
// comments are written: the comments take no lock on `documents`), and the
// COMMENTS notice reaching 20 connections of one room (a separate backend
// process, real websockets). Rows carry the run label in the email and are
// deleted at the end. Every figure is milliseconds: median and p95.

if (!process.env["DATABASE_URL"]?.endsWith("_test"))
  throw new Error("DATABASE_URL must name a database ending in _test");

const LABEL = `bench-comments-${crypto.randomUUID().slice(0, 8)}`;
const BACKEND_DIRECTORY = `${import.meta.dir}/../..`;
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

const summarize = (samples: number[]): string =>
  `median ${percentile(samples, 0.5).toFixed(2)} ms, p95 ${percentile(samples, 0.95).toFixed(2)} ms (n=${samples.length})`;

const timed = async (action: () => Promise<unknown>): Promise<number> => {
  const started = performance.now();

  await action();

  return performance.now() - started;
};

type User = { id: string; token: string };

const signUp = async (index: number): Promise<User> => {
  const response = await serverApp.app.request("/auth/sign-up", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      fullName: "Bench",
      email: `${LABEL}-${index}@example.com`,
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

const request = async (
  user: User,
  path: string,
  init: { body?: unknown; method?: string } = {},
): Promise<Response> =>
  await serverApp.app.request(path, {
    method: init.method ?? "GET",
    headers: {
      authorization: `Bearer ${user.token}`,
      "content-type": "application/json",
    },
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
  });

const createDocument = async (
  user: User,
  paragraphs: number,
): Promise<string> => {
  const doc = new Y.Doc();

  documentContentToYXmlFragment(
    buildContent(paragraphs, "seed"),
    doc.getXmlFragment(COLLABORATION_FRAGMENT_NAME),
  );

  const response = await request(user, "/documents", {
    method: "POST",
    body: { state: encodeCollaborationState(Y.encodeStateAsUpdate(doc)) },
  });

  return documentResponseValidationSchema.parse(await response.json()).id;
};

const position = (): string => {
  const fragment = new Y.Doc().getXmlFragment(COLLABORATION_FRAGMENT_NAME);

  return Buffer.from(
    Y.encodeRelativePosition(
      Y.createRelativePositionFromTypeIndex(fragment, 0),
    ),
  ).toString("base64");
};

const generationOf = async (documentId: string): Promise<string> => {
  const [row] = await database.client
    .select({ generation: documentModel.generation })
    .from(documentModel)
    .where(eq(documentModel.id, documentId));

  return row?.generation ?? "";
};

const longText = (seed: number): string =>
  Array.from({ length: 2000 }, (_, index) =>
    String.fromCharCode(97 + ((index + seed) % 26)),
  ).join("");

const seedThreads = async ({
  authorId,
  documentId,
  openCount,
  repliesIn,
}: {
  authorId: string;
  documentId: string;
  openCount: number;
  repliesIn: number;
}): Promise<string[]> => {
  const generation = await generationOf(documentId);
  const anchor = new Uint8Array(Buffer.from(position(), "base64"));
  const rows = Array.from({ length: openCount }, () => ({
    id: crypto.randomUUID(),
    documentId,
    generation,
    anchorStart: anchor,
    anchorEnd: anchor,
    quote: "q".repeat(200),
    status: "open" as const,
    authorId,
    requestId: crypto.randomUUID(),
  }));

  for (let offset = 0; offset < rows.length; offset += 100) {
    await database.client
      .insert(documentCommentThreadModel)
      .values(rows.slice(offset, offset + 100));
  }

  const comments = rows.flatMap((row, index) => [
    {
      threadId: row.id,
      authorId,
      body: longText(index),
      requestId: row.requestId,
    },
    ...(index < repliesIn
      ? Array.from({ length: 99 }, (_, reply) => ({
          threadId: row.id,
          authorId,
          body: longText(reply),
          requestId: crypto.randomUUID(),
        }))
      : []),
  ]);

  for (let offset = 0; offset < comments.length; offset += 500) {
    await database.client
      .insert(documentCommentModel)
      .values(comments.slice(offset, offset + 500));
  }

  return rows.map((row) => row.id);
};

const documents = new DocumentRepository(database.client);

const measureList = async (owner: User): Promise<void> => {
  const documentId = await createDocument(owner, 20);
  const threadIds = await seedThreads({
    authorId: owner.id,
    documentId,
    openCount: 200,
    repliesIn: 20,
  });
  const samples: number[] = [];
  let bytes = 0;

  for (let run = 0; run < 50; run += 1) {
    samples.push(
      await timed(async () => {
        const response = await request(
          owner,
          `/documents/${documentId}/comments`,
        );

        bytes = (await response.text()).length;
      }),
    );
  }

  console.log(
    `\nGET list, 200 open threads (2000-char first comments, 99 replies in 20): ${summarize(samples)}, ${(bytes / 1024).toFixed(0)} KiB`,
  );

  const detail: number[] = [];
  let detailBytes = 0;

  for (let run = 0; run < 50; run += 1) {
    detail.push(
      await timed(async () => {
        const response = await request(
          owner,
          `/documents/${documentId}/comments/${threadIds[0]}`,
        );

        detailBytes = (await response.text()).length;
      }),
    );
  }

  console.log(
    `GET one thread with 100 comments: ${summarize(detail)}, ${(detailBytes / 1024).toFixed(0)} KiB`,
  );
};

// A comment written while the room writes a 955 KB document, and the room's
// write while comments are written; each against its own baseline.
const measureConcurrency = async (owner: User): Promise<void> => {
  const paragraphs = 7300;
  const documentId = await createDocument(owner, 1);
  const generation = await generationOf(documentId);
  const writers = await Promise.all(
    [1, 2, 3, 4].map(async (index) => await signUp(100 + index)),
  );
  const roomWrite = async (index: number) =>
    await documents.saveCollaborationState({
      generation,
      id: documentId,
      initialVersion: null,
      ensureBaseline: false,
      state: new Uint8Array(8),
      content: buildContent(paragraphs, `w${index}-`),
      excerpt: "",
      title: "t",
      updatedAt: new Date(),
    });
  const share = async (user: User) => {
    const link = await request(owner, `/documents/${documentId}/share-link`, {
      method: "PUT",
      body: { role: "editor" },
    });
    const { token } = z.object({ token: z.string() }).parse(await link.json());

    await request(user, `/share-links/${token}/join`, { method: "POST" });
  };

  for (const user of writers) await share(user);

  let writes = 0;
  const comment = async (user: User) =>
    await request(user, `/documents/${documentId}/comments`, {
      method: "POST",
      body: {
        requestId: crypto.randomUUID(),
        generation,
        anchor: { start: position(), end: position() },
        quote: "q",
        body: `comment ${(writes += 1)}`,
      },
    });
  // 4 users x 20 writes stay under the 30 a minute each.
  const commentSamples = async (): Promise<number[]> => {
    const samples: number[] = [];

    for (let round = 0; round < 20; round += 1) {
      for (const user of writers) {
        samples.push(await timed(async () => await comment(user)));
      }
    }

    return samples;
  };

  const roomAlone: number[] = [];

  for (let run = 0; run < 20; run += 1) {
    roomAlone.push(await timed(async () => await roomWrite(run)));
  }

  const commentAlone = await commentSamples();
  // Wait out the rate window: fresh users for the concurrent run.
  const second = await Promise.all(
    [5, 6, 7, 8].map(async (index) => await signUp(100 + index)),
  );

  for (const user of second) await share(user);

  let running = true;
  const roomDuring: number[] = [];
  const roomLoop = (async () => {
    let run = 100;

    while (running) {
      roomDuring.push(await timed(async () => await roomWrite(run)));
      run += 1;
    }
  })();
  const commentDuring: number[] = [];

  for (let round = 0; round < 20; round += 1) {
    for (const user of second) {
      commentDuring.push(await timed(async () => await comment(user)));
    }
  }

  running = false;
  await roomLoop;

  console.log(
    `\nroom write of ${paragraphs} paragraphs, alone: ${summarize(roomAlone)}`,
  );
  console.log(
    `room write while comments are written:       ${summarize(roomDuring)}`,
  );
  console.log(
    `comment write, alone:                       ${summarize(commentAlone)}`,
  );
  console.log(
    `comment write while the room writes:        ${summarize(commentDuring)}`,
  );
};

// The notice reaching 20 connections: a separate process, real websockets.
const measureBroadcast = async (): Promise<void> => {
  const probe = Bun.serve({ port: 0, fetch: () => new Response("") });
  const { port } = probe;

  void probe.stop(true);

  const base = `http://127.0.0.1:${port}`;
  const backend = Bun.spawn(["bun", "run", "src/index.ts"], {
    cwd: BACKEND_DIRECTORY,
    env: {
      ...Bun.env,
      DATABASE_URL: process.env["DATABASE_URL"] ?? "",
      FRONTEND_ORIGIN: config.collaboration.frontendOrigin,
      PORT: String(port),
    },
    stderr: "ignore",
    stdout: "ignore",
  });
  const providers: WebsocketProvider[] = [];

  class OriginWebSocket extends WebSocket {
    public constructor(url: string | URL) {
      super(url, { headers: { Origin: config.collaboration.frontendOrigin } });
    }
  }

  try {
    for (let attempt = 0; attempt < 200; attempt += 1) {
      try {
        await fetch(`${base}/auth/me`);
        break;
      } catch {
        await Bun.sleep(50);
      }
    }

    const call = async (user: User, path: string, body?: unknown) =>
      await fetch(`${base}${path}`, {
        method: body === undefined ? "GET" : "POST",
        headers: {
          authorization: `Bearer ${user.token}`,
          "content-type": "application/json",
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    const owner = await signUp(200);
    const second = await signUp(201);
    const documentId = await createDocument(owner, 20);
    const link = await request(owner, `/documents/${documentId}/share-link`, {
      method: "PUT",
      body: { role: "viewer" },
    });
    const { token } = z.object({ token: z.string() }).parse(await link.json());

    await request(second, `/share-links/${token}/join`, { method: "POST" });

    const arrivals: Map<string, number[]> = new Map();
    const waiting: (() => void)[] = [];
    let received = 0;

    for (let index = 0; index < 20; index += 1) {
      const user = index < 10 ? owner : second;
      const ticketResponse = await call(
        user,
        `/documents/${documentId}/collaboration-ticket`,
        {
          schemaVersion: getDocumentSchemaVersion(),
          protocolVersion: COLLABORATION_PROTOCOL_VERSION,
        },
      );
      const ticket = collaborationTicketResponseValidationSchema.parse(
        await ticketResponse.json(),
      );
      const provider = new WebsocketProvider(
        `ws://127.0.0.1:${port}/collaboration/yjs`,
        documentId,
        new Y.Doc(),
        {
          WebSocketPolyfill: OriginWebSocket,
          disableBc: true,
          params: { ticket: ticket.ticket },
          shouldReconnect: () => false,
        },
      );

      provider.messageHandlers[CollaborationYjsMessageType.ACK] = (
        _encoder,
        decoder,
      ) => {
        decoding.readVarUint8Array(decoder);
      };
      provider.messageHandlers[CollaborationYjsMessageType.COMMENTS] = (
        _encoder,
        decoder,
      ) => {
        const threadId = decoding.readVarString(decoder);

        const list = arrivals.get(threadId) ?? [];

        list.push(performance.now());
        arrivals.set(threadId, list);
        received += 1;
        for (const wake of waiting.splice(0)) wake();
      };
      providers.push(provider);
    }

    const deadline = Date.now() + 15_000;

    while (!providers.every((provider) => provider.synced)) {
      if (Date.now() > deadline) throw new Error("Connections did not sync.");

      await Bun.sleep(25);
    }

    const generation = await generationOf(documentId);
    const toLast: number[] = [];
    const toFirst: number[] = [];
    const postTimes: number[] = [];

    for (let run = 0; run < 20; run += 1) {
      const before = received;
      const started = performance.now();
      const response = await call(owner, `/documents/${documentId}/comments`, {
        requestId: crypto.randomUUID(),
        generation,
        anchor: { start: position(), end: position() },
        quote: "q",
        body: `broadcast ${run}`,
      });
      const answered = performance.now();
      const threadId = z
        .object({ id: z.guid() })
        .parse(await response.json()).id;

      while (received - before < 20) {
        if (performance.now() - started > 10_000) {
          throw new Error(`Only ${received - before} of 20 notices arrived.`);
        }

        await new Promise<void>((resolve) => {
          waiting.push(resolve);
          setTimeout(resolve, 50);
        });
      }

      const times = arrivals.get(threadId) ?? [];

      postTimes.push(answered - started);
      toFirst.push(Math.min(...times) - started);
      toLast.push(Math.max(...times) - started);
    }

    console.log(
      `\nPOST thread over HTTP while 20 connections are open: ${summarize(postTimes)}`,
    );
    console.log(
      `notice 5 at the first of 20 connections, from the request: ${summarize(toFirst)}`,
    );
    console.log(
      `notice 5 at the last of 20 connections, from the request:  ${summarize(toLast)}`,
    );
  } finally {
    for (const provider of providers) provider.destroy();

    backend.kill("SIGTERM");
    await backend.exited;
  }
};

try {
  const owner = await signUp(0);

  await measureList(owner);
  await measureConcurrency(owner);
  await measureBroadcast();
} finally {
  await database.client
    .delete(userModel)
    .where(like(userModel.email, `${LABEL}-%`));
}

process.exit(0);
