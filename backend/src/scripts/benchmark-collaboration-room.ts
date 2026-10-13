import {
  COLLABORATION_FRAGMENT_NAME,
  CollaborationYjsMessageType,
  type DocumentAccessValue,
  type DocumentContent,
  documentContentToYXmlFragment,
} from "@shared/index";
import * as encoding from "lib0/encoding";
import * as syncProtocol from "y-protocols/sync";
import * as Y from "yjs";
import { YJS_ROOM_LIMITS } from "~/packages/collaboration/libs/constants/collaboration-rule.constant";
import { type ICollaborationConnection } from "~/packages/collaboration/libs/interfaces/interfaces";
import { YjsRoom } from "~/packages/collaboration/libs/packages/yjs-protocol/yjs-protocol";

// Load benchmark of one Yjs room (ticket collaboration-debt/04). Not part
// of `bun test`: `pnpm --filter @driftless/backend bench:collaboration-room`
// (`-- --quick` for a short run). No database, no socket: writers are
// Y.Docs whose keystroke updates are made in advance, then handed to
// `room.message` in arrival order, each call timed with performance.now().
// The room runs on one thread, so the backlog is a queue simulation over
// the measured service times: a message starts once it has arrived and the
// previous one has finished.

const DOCUMENT_ID = "00000000-0000-4000-8000-0000000000be";

const KILOBYTE = 1000;

const PARAGRAPH_TEXT =
  "The quick brown fox jumps over the lazy dog while the editor keeps " +
  "every keystroke in a shared document that several people change.";

const isQuick = process.argv.includes("--quick");

const SIZES = [
  { label: "100 KB", stateBytes: 100 * KILOBYTE },
  { label: "1 MB", stateBytes: 1000 * KILOBYTE },
  { label: "3 MB", stateBytes: 3000 * KILOBYTE },
] as const;

const WRITERS = [1, 3, 10] as const;

const RATES = [10, 30, 100] as const;

// The most messages one scenario times; its window of simulated time is
// shortened to fit (0.3 s at least), since the service time depends on the
// document, not on how fast messages come.
const MAX_MESSAGES = isQuick ? 60 : 300;

const MAX_WINDOW_SECONDS = 5;

const WARM_UP_MESSAGES = isQuick ? 5 : 20;

// The production limits, but the sync bucket counts wall-clock time, and
// the benchmark hands over a scenario's messages faster than their
// simulated arrival: without this a writer past 300 messages would be
// closed with RATE_LIMITED and the rest of its messages would cost nothing.
const LIMITS = {
  ...YJS_ROOM_LIMITS,
  syncRate: {
    capacity: Number.MAX_SAFE_INTEGER,
    rate: Number.MAX_SAFE_INTEGER,
  },
};

type Size = (typeof SIZES)[number];

type Scenario = { rate: number; size: Size; writers: number };

type Result = Scenario & {
  backlog: number;
  busyPerSecond: number;
  closes: number;
  lagMs: number;
  messages: number;
  p50: number;
  p99: number;
};

type Writer = {
  connection: Connection;
  doc: Y.Doc;
  messages: Uint8Array[];
};

class Connection implements ICollaborationConnection {
  public readonly accessReadAt = 0;

  public readonly closes: number[] = [];

  public readonly role: DocumentAccessValue = "editor";

  public readonly sessionTokenHash = "session";

  public readonly userId: string;

  public readonly userName = "Writer";

  public constructor(userId: string) {
    this.userId = userId;
  }

  public close(code: number): void {
    this.closes.push(code);
  }

  public send(): void {
    // Broadcasts are not read: only the room's own work is measured.
  }
}

const syncMessage = (write: (encoder: encoding.Encoder) => void) => {
  const encoder = encoding.createEncoder();

  encoding.writeVarUint(encoder, CollaborationYjsMessageType.SYNC);
  write(encoder);

  return encoding.toUint8Array(encoder);
};

const getContentDoc = (paragraphs: number): Y.Doc => {
  const content: DocumentContent = {
    type: "doc",
    content: [
      {
        type: "heading",
        attrs: { level: 1 },
        content: [{ type: "text", text: "Load" }],
      },
      ...Array.from({ length: paragraphs }, (_, index) => {
        return {
          type: "paragraph" as const,
          content: [
            {
              type: "text" as const,
              text: `${String(index)} ${PARAGRAPH_TEXT}`,
            },
          ],
        };
      }),
    ],
  };
  const doc = new Y.Doc();

  doc.clientID = 1;
  documentContentToYXmlFragment(
    content,
    doc.getXmlFragment(COLLABORATION_FRAGMENT_NAME),
  );

  return doc;
};

const getStateBytes = (doc: Y.Doc): number => {
  return Y.encodeStateAsUpdate(doc).length;
};

// A document whose encoded state is about `stateBytes`. Up to 700 KB it is
// live text. Past it the JSON would near the 1 MiB content limit, so the
// rest is deletion history: paragraphs with every other character deleted,
// which keeps each deleted character a struct of its own (the growth
// ticket collaboration/01 measured).
const buildDocument = (stateBytes: number): Y.Doc => {
  const liveBytes = Math.min(stateBytes, 700 * KILOBYTE);
  const probe = getContentDoc(100);
  const perParagraph = getStateBytes(probe) / 100;

  probe.destroy();

  const doc = getContentDoc(Math.max(1, Math.round(liveBytes / perParagraph)));
  const fragment = doc.getXmlFragment(COLLABORATION_FRAGMENT_NAME);

  for (
    let missing = stateBytes - getStateBytes(doc);
    missing > stateBytes * 0.02;
    missing = stateBytes - getStateBytes(doc)
  ) {
    // About 10 bytes of state per deleted character.
    const length = Math.min(20_000, Math.max(200, Math.round(missing / 10)));
    const element = new Y.XmlElement("paragraph");
    const text = new Y.XmlText();

    doc.transact(() => {
      fragment.insert(fragment.length, [element]);
      element.insert(0, [text]);
      text.insert(0, "x".repeat(length));
    });
    doc.transact(() => {
      for (let index = length - 1; index >= 0; index -= 2) {
        text.delete(index, 1);
      }
    });
  }

  return doc;
};

const percentile = (sorted: readonly number[], fraction: number): number => {
  return (
    sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))] ??
    0
  );
};

const createWriter = (
  room: YjsRoom,
  state: Uint8Array,
  index: number,
): Writer => {
  const doc = new Y.Doc();
  const connection = new Connection(`writer-${String(index)}`);

  doc.clientID = 1000 + index;
  Y.applyUpdate(doc, state);
  room.join(connection);
  // Its first sync step 2: nothing the room lacks.
  room.message(
    connection,
    syncMessage((encoder) => {
      encoding.writeVarUint(encoder, syncProtocol.messageYjsSyncStep2);
      encoding.writeVarUint8Array(
        encoder,
        Y.encodeStateAsUpdate(doc, Y.encodeStateVectorFromUpdate(state)),
      );
    }),
  );

  return { connection, doc, messages: [] };
};

// Keystrokes at the end of the writer's own paragraph, spread over the
// document; one message each, as y-websocket sends them.
const typeKeystrokes = (
  writer: Writer,
  {
    index,
    keystrokes,
    writers,
  }: {
    index: number;
    keystrokes: number;
    writers: number;
  },
): void => {
  const fragment = writer.doc.getXmlFragment(COLLABORATION_FRAGMENT_NAME);
  const live = Math.min(fragment.length - 2, 4000);
  const element = fragment.get(
    1 + Math.floor((live * (index + 1)) / (writers + 1)),
  );
  const text = element instanceof Y.XmlElement ? element.get(0) : null;

  if (!(text instanceof Y.XmlText)) {
    throw new TypeError("A writer's paragraph has no text.");
  }

  writer.doc.on("update", (update: Uint8Array) => {
    writer.messages.push(
      syncMessage((encoder) => {
        syncProtocol.writeUpdate(encoder, update);
      }),
    );
  });

  for (let key = 0; key < keystrokes; key += 1) {
    text.insert(text.length, "abcdefghij"[key % 10] ?? "a");
  }
};

const runScenario = (state: Uint8Array, scenario: Scenario): Result => {
  const { rate, writers } = scenario;
  const room = new YjsRoom(
    {
      content: { type: "doc", content: [] },
      documentId: DOCUMENT_ID,
      onChange: () => {
        // The registry's debounce timers are not part of the room.
      },
      state,
      version: 1,
    },
    LIMITS,
  );
  const windowSeconds = Math.min(
    MAX_WINDOW_SECONDS,
    Math.max(0.3, MAX_MESSAGES / (writers * rate)),
  );
  const perWriter = Math.max(1, Math.round(rate * windowSeconds));
  const team = Array.from({ length: writers }, (_, index) =>
    createWriter(room, state, index),
  );

  for (const [index, writer] of team.entries()) {
    typeKeystrokes(writer, {
      index,
      keystrokes: perWriter + (index === 0 ? WARM_UP_MESSAGES : 0),
      writers,
    });
  }

  const [first] = team;

  for (const message of first?.messages.splice(0, WARM_UP_MESSAGES) ?? []) {
    room.message(first?.connection ?? new Connection("none"), message);
  }

  // Writer w sends its k-th keystroke at (k + w / writers) / rate seconds.
  const arrivals = team
    .flatMap((writer, index) =>
      writer.messages.map((message, key) => {
        return {
          at: ((key + index / writers) / rate) * 1000,
          connection: writer.connection,
          message,
        };
      }),
    )
    .sort((left, right) => left.at - right.at);
  const lastArrival = arrivals.at(-1)?.at ?? 0;
  const services: number[] = [];
  let finishedAt = 0;
  let lagMs = 0;
  let backlog = 0;

  for (const arrival of arrivals) {
    const startedAt = performance.now();

    room.message(arrival.connection, arrival.message);

    const service = performance.now() - startedAt;

    const startsAt = Math.max(finishedAt, arrival.at);

    services.push(service);
    finishedAt = startsAt + service;
    lagMs = Math.max(lagMs, finishedAt - arrival.at);

    // Not started when the last message arrived: waiting in the queue then.
    if (startsAt > lastArrival) {
      backlog += 1;
    }
  }

  const sorted = services.toSorted((left, right) => left - right);
  const busy = services.reduce((sum, value) => sum + value, 0);
  const closes = team.reduce(
    (sum, writer) => sum + writer.connection.closes.length,
    0,
  );

  room.destroy();

  for (const writer of team) {
    writer.doc.destroy();
  }

  return {
    ...scenario,
    backlog,
    busyPerSecond: busy / windowSeconds,
    closes,
    lagMs,
    messages: services.length,
    p50: percentile(sorted, 0.5),
    p99: percentile(sorted, 0.99),
  };
};

const format = (value: number): string => value.toFixed(1);

process.stdout.write(
  `Bun ${Bun.version}, ${isQuick ? "quick" : "full"} run\n\n` +
    "| Document | Writers | Updates/s each | Messages | Event loop ms/s | p50 ms | p99 ms | Backlog | Max lag ms | Closes |\n" +
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |\n",
);

for (const size of SIZES) {
  const doc = buildDocument(size.stateBytes);
  const state = Y.encodeStateAsUpdate(doc);
  const label = `${size.label} (${String(Math.round(state.length / KILOBYTE))} KB)`;

  doc.destroy();

  for (const writers of WRITERS) {
    for (const rate of RATES) {
      const result = runScenario(state, { rate, size, writers });

      process.stdout.write(
        `| ${label} | ${String(writers)} | ${String(rate)} | ${String(result.messages)} | ${format(result.busyPerSecond)} | ${format(result.p50)} | ${format(result.p99)} | ${String(result.backlog)} | ${format(result.lagMs)} | ${String(result.closes)} |\n`,
      );
    }
  }
}
