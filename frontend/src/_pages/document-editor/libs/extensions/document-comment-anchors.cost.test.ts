import {
  COLLABORATION_FRAGMENT_NAME,
  documentContentToYXmlFragment,
  documentContentValidationSchema,
} from "@shared/index";
import { Editor, type JSONContent } from "@tiptap/react";
import { afterEach, beforeEach, describe, it, vi } from "vitest";
import * as Y from "yjs";
import { getCommentAnchor } from "../helpers/get-comment-anchor.helper";
import {
  type CommentAnchorThread,
  getCommentAnchorsStore,
} from "../helpers/get-comment-anchors-store.helper";
import { addTrailingParagraph } from "../helpers/helpers";
import { COMMENT_ANCHOR_RECOMPUTE_DELAY } from "./document-comment-anchors.extension";
import { getDocumentExtensions } from "./get-document-extensions";

// Cost of the comment anchors' decorations (ticket comments/06, the budget
// of ADR-0019: a full recompute on another client's change, ~116 ms for 200
// anchors on ~955 KB in the ADR's probe). A measurement, not a test: it runs
// only with `MEASURE_COMMENT_ANCHORS=1 pnpm exec vitest run <this file>`,
// prints its figures to stdout and asserts nothing, so `pnpm test`
// skips it. Figures are milliseconds in jsdom (the browser's layout is not in
// them): median of RUNS and the largest.

const GENERATION = "11111111-1111-4111-8111-111111111111";
const REMOTE = Symbol("remote");
const RUNS = 9;

type Client = { doc: Y.Doc; editor: Editor; outbox: Uint8Array[] };

const clients: Client[] = [];

const nowMs = (): number => Number(process.hrtime.bigint()) / 1_000_000;

const summarize = (samples: number[]): string => {
  const sorted = samples.toSorted((a, b) => a - b);

  return `median ${(sorted[Math.floor(sorted.length / 2)] ?? 0).toFixed(2)} ms, max ${(sorted.at(-1) ?? 0).toFixed(2)} ms (n=${String(sorted.length)})`;
};

const paragraph = (value: string): JSONContent => ({
  type: "paragraph",
  content: [{ type: "text", text: value }],
});

const buildContent = (paragraphs: number): JSONContent => ({
  type: "doc",
  content: [
    {
      type: "heading",
      attrs: { level: 1 },
      content: [{ type: "text", text: "Title" }],
    },
    ...Array.from({ length: paragraphs }, (_, index) =>
      paragraph(
        `Paragraph ${String(index)} the quick brown fox jumps over the lazy dog while the editor keeps`,
      ),
    ),
  ],
});

const stateOf = (content: JSONContent): Uint8Array => {
  const seed = new Y.Doc();

  documentContentToYXmlFragment(
    documentContentValidationSchema.parse(addTrailingParagraph(content)),
    seed.getXmlFragment(COLLABORATION_FRAGMENT_NAME),
  );

  return Y.encodeStateAsUpdate(seed);
};

const createClient = (state: Uint8Array): Client => {
  const doc = new Y.Doc();
  const element = document.createElement("div");

  Y.applyUpdate(doc, state, REMOTE);
  document.body.append(element);

  const client: Client = {
    doc,
    outbox: [],
    editor: new Editor({
      element,
      extensions: getDocumentExtensions("", {
        isEditable: true,
        collaboration: { document: doc },
      }),
    }),
  };

  doc.on("update", (update: Uint8Array, origin: unknown) => {
    if (origin !== REMOTE) client.outbox.push(update);
  });
  clients.push(client);

  return client;
};

const positionOf = (editor: Editor, value: string): number => {
  let position = -1;

  editor.state.doc.descendants((node, at) => {
    if (position === -1 && node.isText && node.text?.includes(value)) {
      position = at + node.text.indexOf(value);
    }

    return position === -1;
  });

  if (position === -1) throw new Error(`"${value}" is not in the document`);

  return position;
};

const threadsOn = (
  editor: Editor,
  paragraphs: number,
  count: number,
): CommentAnchorThread[] =>
  Array.from({ length: count }, (_, index) => {
    const word = `Paragraph ${String(Math.floor((index * paragraphs) / count))} the`;
    const from = positionOf(editor, word);

    editor.commands.setTextSelection({ from, to: from + word.length });

    const made = getCommentAnchor(editor);

    if (made === null) throw new Error("no anchor");

    return {
      id: `thread-${String(index)}`,
      generation: GENERATION,
      anchor: made.anchor,
    };
  });

const deliver = (from: Client, to: Client): void => {
  for (const update of from.outbox.splice(0))
    Y.applyUpdate(to.doc, update, REMOTE);
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});

afterEach(() => {
  for (const client of clients.splice(0)) {
    client.editor.destroy();
    client.doc.destroy();
  }

  document.body.replaceChildren();
  vi.useRealTimers();
});

const measure = async (label: string, paragraphs: number, anchors: number) => {
  const state = stateOf(buildContent(paragraphs));
  const ada = createClient(state);
  const alan = createClient(state);
  const threads = threadsOn(ada.editor, paragraphs, anchors);
  const bytes = Y.encodeStateAsUpdate(ada.doc).length;
  const setAlan: number[] = [];
  const diffMove: number[] = [];
  const recompute: number[] = [];
  const localEdit: number[] = [];

  let started = nowMs();

  getCommentAnchorsStore(alan.editor)?.setThreads({
    threads,
    generation: GENERATION,
  });
  getCommentAnchorsStore(ada.editor)?.setThreads({
    threads,
    generation: GENERATION,
  });
  await Promise.resolve();
  setAlan.push(nowMs() - started);

  for (let run = 0; run < RUNS; run += 1) {
    // Another client types at the top: the shift by the difference, then the
    // coalesced full recompute after COMMENT_ANCHOR_RECOMPUTE_DELAY.
    ada.editor.commands.insertContentAt(positionOf(ada.editor, "Title"), "x");
    started = nowMs();
    deliver(ada, alan);
    diffMove.push(nowMs() - started);
    started = nowMs();
    vi.advanceTimersByTime(COMMENT_ANCHOR_RECOMPUTE_DELAY);
    recompute.push(nowMs() - started);

    // A local edit in the middle of the document, with the anchors drawn.
    const middle = positionOf(
      ada.editor,
      `Paragraph ${String(Math.floor(paragraphs / 2))} the`,
    );

    started = nowMs();
    ada.editor.commands.insertContentAt(middle, "y");
    localEdit.push(nowMs() - started);
    deliver(ada, alan);
    vi.advanceTimersByTime(COMMENT_ANCHOR_RECOMPUTE_DELAY);
  }

  process.stdout.write(
    `\n${label}: ${String(paragraphs)} paragraphs, Y state ${(bytes / 1024).toFixed(0)} KiB, ${String(anchors)} anchors\n`,
  );
  process.stdout.write(
    `  first setThreads (microtask recompute): ${summarize(setAlan)}\n`,
  );
  process.stdout.write(
    `  remote change, shift by the difference: ${summarize(diffMove)}\n`,
  );
  process.stdout.write(
    `  remote change, full recompute (250 ms later): ${summarize(recompute)}\n`,
  );
  process.stdout.write(
    `  local edit with the anchors drawn: ${summarize(localEdit)}\n`,
  );
};

describe.skipIf(process.env["MEASURE_COMMENT_ANCHORS"] !== "1")(
  "comment anchors cost",
  () => {
    it("20 anchors on a 3 KB document", { timeout: 120_000 }, async () => {
      await measure("small", 20, 20);
    });

    it("200 anchors on a ~955 KB document", { timeout: 600_000 }, async () => {
      await measure("large", 7300, 200);
    });
  },
);
