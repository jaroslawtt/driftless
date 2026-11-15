import {
  COLLABORATION_FRAGMENT_NAME,
  documentContentToYXmlFragment,
  documentContentValidationSchema,
} from "@shared/index";
import { Editor, type JSONContent } from "@tiptap/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { getCommentAnchor } from "../helpers/get-comment-anchor.helper";
import {
  getCommentAnchorsStore,
  type CommentAnchorThread,
} from "../helpers/get-comment-anchors-store.helper";
import { addTrailingParagraph } from "../helpers/helpers";
import { CommentDetachedReason } from "../helpers/resolve-comment-anchor.helper";
import { COMMENT_ANCHOR_RECOMPUTE_DELAY } from "./document-comment-anchors.extension";
import { getDocumentExtensions } from "./get-document-extensions";

// Two editors over two Y.Docs linked in memory, as collaboration.test.ts does:
// an update from "the server" is applied with origin REMOTE.

const REMOTE = Symbol("remote");
const GENERATION = "11111111-1111-4111-8111-111111111111";
const OTHER_GENERATION = "22222222-2222-4222-8222-222222222222";

type Client = { doc: Y.Doc; editor: Editor; outbox: Uint8Array[] };

const clients: Client[] = [];

const text = (value: string): JSONContent => ({ type: "text", text: value });
const paragraph = (value: string): JSONContent => ({
  type: "paragraph",
  content: [text(value)],
});
const cell = (value: string): JSONContent => ({
  type: "tableCell",
  attrs: { colspan: 1, rowspan: 1, colwidth: null },
  content: [paragraph(value)],
});

const CONTENT = {
  type: "doc",
  content: [
    {
      type: "heading",
      attrs: { level: 1 },
      content: [text("Title")],
    },
    paragraph("The quick brown fox"),
    paragraph("Second paragraph"),
    {
      type: "table",
      content: [
        {
          type: "tableRow",
          content: [cell("cell one"), cell("cell two")],
        },
      ],
    },
  ],
} satisfies JSONContent;

const getSeedState = (): Uint8Array => {
  const seed = new Y.Doc();

  documentContentToYXmlFragment(
    documentContentValidationSchema.parse(addTrailingParagraph(CONTENT)),
    seed.getXmlFragment(COLLABORATION_FRAGMENT_NAME),
  );

  return Y.encodeStateAsUpdate(seed);
};

const createClient = (state: Uint8Array, isEditable = true): Client => {
  const doc = new Y.Doc();
  const element = document.createElement("div");

  Y.applyUpdate(doc, state, REMOTE);
  document.body.append(element);

  const client: Client = {
    doc,
    outbox: [],
    editor: new Editor({
      element,
      editable: isEditable,
      extensions: getDocumentExtensions("", {
        isEditable,
        collaboration: { document: doc },
      }),
    }),
  };

  doc.on("update", (update: Uint8Array, origin: unknown) => {
    if (origin !== REMOTE) {
      client.outbox.push(update);
    }
  });
  clients.push(client);

  return client;
};

const deliver = (): void => {
  for (const from of clients) {
    for (const update of from.outbox.splice(0)) {
      for (const to of clients) {
        if (to !== from) {
          Y.applyUpdate(to.doc, update, REMOTE);
        }
      }
    }
  }
};

const positionIn = (editor: Editor, value: string, offset = 0): number => {
  let position = -1;

  editor.state.doc.descendants((node, at) => {
    if (position === -1 && node.isText && node.text?.includes(value)) {
      position = at + node.text.indexOf(value) + offset;
    }
  });

  if (position === -1) {
    throw new Error(`"${value}" is not in the document`);
  }

  return position;
};

// A thread on the text from `from` to `to` (strings that occur in the
// document), made as the panel makes one.
const threadOn = (
  editor: Editor,
  id: string,
  from: string,
  to: string = from,
  generation = GENERATION,
): CommentAnchorThread => {
  editor.commands.setTextSelection({
    from: positionIn(editor, from),
    to: positionIn(editor, to) + to.length,
  });

  const made = getCommentAnchor(editor);

  if (made === null) {
    throw new Error("no anchor");
  }

  return { id, generation, anchor: made.anchor };
};

const flush = async (): Promise<void> => {
  await Promise.resolve();
};

const mark = (client: Client, id: string): string => {
  return [
    ...client.editor.view.dom.querySelectorAll(`[data-thread-id="${id}"]`),
  ]
    .map((element) => element.textContent)
    .join("");
};

const place = (client: Client, id: string) => {
  const store = getCommentAnchorsStore(client.editor);

  return store?.getSnapshot().get(id);
};

const setThreads = async (
  client: Client,
  threads: CommentAnchorThread[],
  generation: null | string = GENERATION,
): Promise<void> => {
  getCommentAnchorsStore(client.editor)?.setThreads({ threads, generation });
  await flush();
};

const setup = async (
  ...threads: ((editor: Editor) => CommentAnchorThread)[]
): Promise<{ ada: Client; alan: Client; list: CommentAnchorThread[] }> => {
  const state = getSeedState();
  const ada = createClient(state);
  const alan = createClient(state);
  const list = threads.map((make) => make(ada.editor));

  await setThreads(ada, list);
  await setThreads(alan, list);

  return { ada, alan, list };
};

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  for (const client of clients.splice(0)) {
    client.editor.destroy();
    client.doc.destroy();
  }

  document.body.replaceChildren();
  vi.useRealTimers();
});

describe("DocumentCommentAnchors", () => {
  it("draws the anchor over its text, at both clients, a viewer too", async () => {
    const state = getSeedState();
    const ada = createClient(state);
    const viewer = createClient(state, false);
    const thread = threadOn(ada.editor, "t1", "quick brown");

    await setThreads(ada, [thread]);
    await setThreads(viewer, [thread]);

    expect(mark(ada, "t1")).toBe("quick brown");
    expect(mark(viewer, "t1")).toBe("quick brown");
    expect(
      viewer.editor.view.dom.querySelector(".comment-anchor"),
    ).not.toBeNull();
  });

  it("follows an insert before the anchor at once and grows with one inside", async () => {
    const { ada, alan } = await setup((editor) =>
      threadOn(editor, "t1", "quick brown"),
    );

    ada.editor.commands.insertContentAt(positionIn(ada.editor, "The"), "Oh! ");
    deliver();

    // Shifted by the change's difference before any recompute ran.
    expect(mark(alan, "t1")).toBe("quick brown");

    ada.editor.commands.insertContentAt(
      positionIn(ada.editor, "brown", 2),
      "--",
    );
    deliver();
    vi.advanceTimersByTime(COMMENT_ANCHOR_RECOMPUTE_DELAY);

    expect(mark(alan, "t1")).toBe("quick br--own");
    expect(mark(ada, "t1")).toBe("quick br--own");
  });

  it("moves a local edit's anchors by tr.mapping alone: no recompute follows", async () => {
    const { ada } = await setup((editor) =>
      threadOn(editor, "t1", "quick brown"),
    );
    const listener = vi.fn();

    getCommentAnchorsStore(ada.editor)?.subscribe(listener);
    ada.editor.commands.insertContentAt(positionIn(ada.editor, "The"), "Oh! ");

    expect(mark(ada, "t1")).toBe("quick brown");

    ada.editor.commands.insertContentAt(
      positionIn(ada.editor, "brown", 2),
      "-",
    );

    expect(mark(ada, "t1")).toBe("quick br-own");
    // One publish per edit (the mapped places); a recompute would add more.
    expect(listener).toHaveBeenCalledTimes(2);

    vi.advanceTimersByTime(COMMENT_ANCHOR_RECOMPUTE_DELAY * 4);
    await flush();

    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("coalesces a series of remote changes into one recompute", async () => {
    const { ada, alan } = await setup((editor) =>
      threadOn(editor, "t1", "quick brown"),
    );
    const store = getCommentAnchorsStore(alan.editor);
    const listener = vi.fn();
    store?.subscribe(listener);

    for (const word of ["a", "b", "c", "d"]) {
      ada.editor.commands.insertContentAt(positionIn(ada.editor, "The"), word);
      deliver();
    }

    const before = listener.mock.calls.length;

    vi.advanceTimersByTime(COMMENT_ANCHOR_RECOMPUTE_DELAY);
    vi.advanceTimersByTime(COMMENT_ANCHOR_RECOMPUTE_DELAY * 4);
    // One recompute publishes once.
    expect(listener.mock.calls.length - before).toBe(1);
    expect(mark(alan, "t1")).toBe(mark(ada, "t1"));
  });

  it("detaches a thread whose text was all deleted, and brings it back on Undo", async () => {
    const { ada, alan } = await setup((editor) =>
      threadOn(editor, "t1", "quick brown"),
    );

    ada.editor.commands.deleteRange({
      from: positionIn(ada.editor, "quick brown"),
      to: positionIn(ada.editor, "quick brown") + "quick brown".length,
    });
    deliver();
    vi.advanceTimersByTime(COMMENT_ANCHOR_RECOMPUTE_DELAY);

    expect(place(alan, "t1")).toEqual({
      status: "detached",
      reason: CommentDetachedReason.DELETED,
    });
    expect(mark(alan, "t1")).toBe("");
    expect(alan.editor.view.dom.querySelector(".comment-anchor")).toBeNull();

    ada.editor.commands.undo();
    deliver();
    vi.advanceTimersByTime(COMMENT_ANCHOR_RECOMPUTE_DELAY);

    expect(mark(alan, "t1")).toBe("quick brown");
    expect(place(alan, "t1")?.status).toBe("attached");
  });

  it("an author's own deletion detaches at once with the reason found by the next recompute", async () => {
    const { ada } = await setup((editor) =>
      threadOn(editor, "t1", "quick brown"),
    );
    const listener = vi.fn();

    getCommentAnchorsStore(ada.editor)?.subscribe(listener);
    ada.editor.commands.deleteRange({
      from: positionIn(ada.editor, "quick brown"),
      to: positionIn(ada.editor, "quick brown") + "quick brown".length,
    });

    expect(place(ada, "t1")?.status).toBe("detached");
    expect(listener).toHaveBeenCalledTimes(1);

    // The mapped collapse asks for one recompute, which settles the reason.
    vi.advanceTimersByTime(COMMENT_ANCHOR_RECOMPUTE_DELAY);

    expect(listener).toHaveBeenCalledTimes(2);

    expect(place(ada, "t1")).toEqual({
      status: "detached",
      reason: CommentDetachedReason.DELETED,
    });
  });

  it("detaches as unavailable when a whole block holding the anchor is deleted", async () => {
    const { ada, alan } = await setup((editor) =>
      threadOn(editor, "t1", "Second paragraph"),
    );
    const from = positionIn(ada.editor, "Second paragraph") - 1;

    ada.editor.commands.deleteRange({
      from,
      to: from + "Second paragraph".length + 2,
    });
    deliver();
    vi.advanceTimersByTime(COMMENT_ANCHOR_RECOMPUTE_DELAY);

    expect(place(alan, "t1")).toEqual({
      status: "detached",
      reason: CommentDetachedReason.UNAVAILABLE,
    });
  });

  it("an anchor the client cannot place is detached until the update arrives, then in the text", async () => {
    const state = getSeedState();
    const ada = createClient(state);
    const alan = createClient(state);

    ada.editor.commands.insertContentAt(
      positionIn(ada.editor, "Second"),
      "NEWTEXT ",
    );

    const thread = threadOn(ada.editor, "t1", "NEWTEXT");

    await setThreads(alan, [thread]);

    expect(place(alan, "t1")).toEqual({
      status: "detached",
      reason: CommentDetachedReason.UNAVAILABLE,
    });

    deliver();
    vi.advanceTimersByTime(COMMENT_ANCHOR_RECOMPUTE_DELAY);

    expect(mark(alan, "t1")).toBe("NEWTEXT");
  });

  it("holds an anchor across paragraphs and one in a table cell, both following edits above", async () => {
    const { ada, alan } = await setup(
      (editor) => threadOn(editor, "across", "brown fox", "Second"),
      (editor) => threadOn(editor, "cell", "cell two"),
    );

    expect(mark(alan, "across")).toBe("brown foxSecond");
    expect(mark(alan, "cell")).toBe("cell two");

    ada.editor.commands.insertContentAt(positionIn(ada.editor, "The"), "More ");
    deliver();
    vi.advanceTimersByTime(COMMENT_ANCHOR_RECOMPUTE_DELAY);

    expect(mark(alan, "across")).toBe("brown foxSecond");
    expect(mark(alan, "cell")).toBe("cell two");
  });

  it("detaches with the restore reason when the generation differs, and not before it is known", async () => {
    const state = getSeedState();
    const ada = createClient(state);
    const thread = threadOn(
      ada.editor,
      "old",
      "quick",
      "quick",
      OTHER_GENERATION,
    );
    const current = threadOn(ada.editor, "new", "fox");

    await setThreads(ada, [thread, current], GENERATION);

    expect(place(ada, "old")).toEqual({
      status: "detached",
      reason: CommentDetachedReason.RESTORED,
    });
    expect(mark(ada, "new")).toBe("fox");

    await setThreads(ada, [thread, current], null);

    expect(mark(ada, "old")).toBe("quick");
  });

  it("draws the active thread stronger", async () => {
    const { ada } = await setup((editor) =>
      threadOn(editor, "t1", "quick brown"),
    );

    getCommentAnchorsStore(ada.editor)?.setActive("t1");

    expect(
      ada.editor.view.dom.querySelector(".comment-anchor-active"),
    ).not.toBeNull();

    getCommentAnchorsStore(ada.editor)?.setActive(null);

    expect(
      ada.editor.view.dom.querySelector(".comment-anchor-active"),
    ).toBeNull();
  });

  it("changes nothing in the document or the Y.Doc, and the same list again does no work", async () => {
    const state = getSeedState();
    const ada = createClient(state);
    const before = JSON.stringify(ada.editor.getJSON());
    const stateBefore = Y.encodeStateAsUpdate(ada.doc);
    const thread = threadOn(ada.editor, "t1", "quick brown");

    await setThreads(ada, [thread]);

    const dispatch = vi.fn();

    ada.editor.on("transaction", dispatch);
    await setThreads(ada, [{ ...thread }]);

    expect(dispatch).not.toHaveBeenCalled();
    expect(JSON.stringify(ada.editor.getJSON())).toBe(before);
    expect(ada.editor.getHTML()).not.toContain("comment-anchor");
    expect(Y.encodeStateAsUpdate(ada.doc)).toEqual(stateBefore);
    expect(ada.outbox).toEqual([]);
  });

  it("a recompute pending when the editor is destroyed runs nothing and throws nothing", async () => {
    const { ada, alan } = await setup((editor) =>
      threadOn(editor, "t1", "quick brown"),
    );

    const listener = vi.fn();

    getCommentAnchorsStore(alan.editor)?.subscribe(listener);
    ada.editor.commands.insertContentAt(positionIn(ada.editor, "The"), "x");
    deliver();

    const published = listener.mock.calls.length;

    alan.editor.destroy();
    expect(() => {
      vi.advanceTimersByTime(COMMENT_ANCHOR_RECOMPUTE_DELAY * 2);
    }).not.toThrow();
    expect(listener).toHaveBeenCalledTimes(published);
    // A late list for a destroyed editor is ignored.
    expect(() => {
      getCommentAnchorsStore(alan.editor)?.setThreads({
        threads: [],
        generation: null,
      });
    }).not.toThrow();
  });

  it("finds the shortest thread at a position", async () => {
    const { alan } = await setup(
      (editor) => threadOn(editor, "wide", "quick brown fox"),
      (editor) => threadOn(editor, "narrow", "brown"),
    );
    const store = getCommentAnchorsStore(alan.editor);

    expect(store?.getThreadAt(positionIn(alan.editor, "brown", 1))).toBe(
      "narrow",
    );
    expect(store?.getThreadAt(positionIn(alan.editor, "quick", 1))).toBe(
      "wide",
    );
    expect(store?.getThreadAt(positionIn(alan.editor, "Second", 1))).toBeNull();
  });
});
