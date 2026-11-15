import { isChangeOrigin } from "@tiptap/extension-collaboration";
import { type Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, type EditorState } from "@tiptap/pm/state";
import { StepMap } from "@tiptap/pm/transform";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import { Extension } from "@tiptap/react";
import {
  type CommentAnchorInputs,
  type CommentAnchorPositions,
  type CommentAnchorsStore,
} from "../helpers/get-comment-anchors-store.helper";
import {
  CommentDetachedReason,
  resolveCommentAnchor,
  type ResolvedCommentAnchor,
} from "../helpers/resolve-comment-anchor.helper";

// How long a series of changes from the Y.Doc (another client's edits, Undo,
// the server's repairs) waits before the anchors are placed again. ADR-0019's
// probe measured a full recompute of 200 threads at about 116 ms on a 955 KB
// document, so a recompute per received update would be many frames; one
// every 250 ms at most keeps the cost under half of a busy editor's time in
// the worst case, and a short document pays a millisecond or two. Until it
// runs, the old places are shifted by the difference between the document
// before and after the change (`getChangeMap`), so a highlight is off by at
// most what an unseen edit moved. Ticket comments/06 measures it again.
const COMMENT_ANCHOR_RECOMPUTE_DELAY = 250;

type Pending = "later" | "now" | null;

type PluginState = {
  inputs: CommentAnchorInputs;
  activeId: null | string;
  positions: CommentAnchorPositions;
  decorations: DecorationSet;
  // Whether the places must be worked out again: "now" after the thread list
  // changed, "later" (coalesced) after a change from the Y.Doc.
  pending: Pending;
};

type Meta =
  | { type: "active"; id: null | string }
  | { type: "inputs"; inputs: CommentAnchorInputs }
  | { type: "resolved"; positions: CommentAnchorPositions };

const pluginKey = new PluginKey<PluginState>("documentCommentAnchors");

const EMPTY_POSITIONS: CommentAnchorPositions = new Map();

const buildDecorations = (
  doc: ProseMirrorNode,
  positions: CommentAnchorPositions,
  activeId: null | string,
): DecorationSet => {
  const decorations: Decoration[] = [];

  for (const [id, place] of positions) {
    if (place.status === "attached") {
      decorations.push(
        Decoration.inline(place.from, place.to, {
          class:
            id === activeId
              ? "comment-anchor comment-anchor-active"
              : "comment-anchor",
          "data-thread-id": id,
        }),
      );
    }
  }

  return DecorationSet.create(doc, decorations);
};

const areInputsEqual = (
  a: CommentAnchorInputs,
  b: CommentAnchorInputs,
): boolean => {
  return (
    a.generation === b.generation &&
    a.threads.length === b.threads.length &&
    a.threads.every((thread, index) => {
      const other = b.threads[index];

      return (
        other !== undefined &&
        thread.id === other.id &&
        thread.generation === other.generation &&
        thread.anchor.start === other.anchor.start &&
        thread.anchor.end === other.anchor.end
      );
    })
  );
};

// A change that came from the Y.Doc replaces the whole document in one step,
// which maps nothing. The one region that differs is found by comparing the
// two documents (unchanged nodes are shared, so the walk is short).
const getChangeMap = (
  before: ProseMirrorNode,
  after: ProseMirrorNode,
): StepMap | null => {
  const start = before.content.findDiffStart(after.content);

  if (start === null) {
    return null;
  }

  const end = before.content.findDiffEnd(after.content);

  if (end === null) {
    return null;
  }

  let { a: endBefore, b: endAfter } = end;

  if (endBefore < start || endAfter < start) {
    const shift = start - Math.min(endBefore, endAfter);

    endBefore += shift;
    endAfter += shift;
  }

  return new StepMap([start, endBefore - start, endAfter - start]);
};

type Mapper = { map: (position: number, assoc?: number) => number };

// An end moved through an edit. The start keeps an insertion at its edge
// inside the anchor and the end does not, as a Yjs relative position
// without `assoc` does (ADR-0019 probe, a3 and a4).
const mapPositions = (
  positions: CommentAnchorPositions,
  mapping: Mapper,
): { positions: CommentAnchorPositions; hasCollapsed: boolean } => {
  const next = new Map<string, ResolvedCommentAnchor>();
  let hasCollapsed = false;

  for (const [id, place] of positions) {
    if (place.status !== "attached") {
      next.set(id, place);

      continue;
    }

    const from = mapping.map(place.from, -1);
    const to = mapping.map(place.to, -1);

    if (to <= from) {
      hasCollapsed = true;
      next.set(id, {
        status: "detached",
        reason: CommentDetachedReason.DELETED,
      });
    } else {
      next.set(id, { status: "attached", from, to });
    }
  }

  return { positions: next, hasCollapsed };
};

const resolveAll = (
  state: EditorState,
  inputs: CommentAnchorInputs,
): CommentAnchorPositions => {
  if (inputs.threads.length === 0) {
    return EMPTY_POSITIONS;
  }

  const next = new Map<string, ResolvedCommentAnchor>();

  for (const thread of inputs.threads) {
    if (inputs.generation !== null && thread.generation !== inputs.generation) {
      next.set(thread.id, {
        status: "detached",
        reason: CommentDetachedReason.RESTORED,
      });

      continue;
    }

    next.set(
      thread.id,
      resolveCommentAnchor(state, thread.anchor) ?? {
        status: "detached",
        reason: CommentDetachedReason.UNAVAILABLE,
      },
    );
  }

  return next;
};

const withMostUrgent = (held: Pending, wanted: Pending): Pending => {
  return held === "now" || wanted === "now" ? "now" : (wanted ?? held);
};

const createStore = (): CommentAnchorsStore & {
  publish: (positions: CommentAnchorPositions) => void;
  attach: (view: null | EditorView) => void;
} => {
  const listeners = new Set<() => void>();
  let snapshot: CommentAnchorPositions = EMPTY_POSITIONS;
  let attached: null | EditorView = null;

  const dispatchMeta = (meta: Meta): void => {
    if (attached === null) {
      return;
    }

    attached.dispatch(
      attached.state.tr.setMeta(pluginKey, meta).setMeta("addToHistory", false),
    );
  };

  return {
    subscribe: (listener) => {
      listeners.add(listener);

      return (): void => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => snapshot,
    getThreadAt: (position) => {
      let found: null | { id: string; size: number } = null;

      for (const [id, place] of snapshot) {
        if (
          place.status === "attached" &&
          place.from <= position &&
          position < place.to
        ) {
          const size = place.to - place.from;

          if (
            found === null ||
            size < found.size ||
            (size === found.size && id < found.id)
          ) {
            found = { id, size };
          }
        }
      }

      return found?.id ?? null;
    },
    setThreads: (inputs) => {
      const held = attached && pluginKey.getState(attached.state);

      if (held && areInputsEqual(held.inputs, inputs)) {
        return;
      }

      dispatchMeta({ type: "inputs", inputs });
    },
    setActive: (id) => {
      dispatchMeta({ type: "active", id });
    },
    attach: (view) => {
      attached = view;
    },
    publish: (positions) => {
      if (positions === snapshot) {
        return;
      }

      snapshot = positions;

      for (const listener of [...listeners]) {
        listener();
      }
    },
  };
};

type AnchorsStorage = { store: ReturnType<typeof createStore> };

/**
 * Draws each open comment thread's anchor as an inline decoration over its
 * text (ADR-0019, decisions 2 and 13; ticket comments/05). The document, the
 * Y.Doc, the history and the search never see it. The page hands it the
 * threads with `setCommentAnchorThreads`; it keeps where each one is and
 * says so through `getCommentAnchorsStore`, so the panel can order the
 * threads by place and show the ones with none as "Detached".
 *
 * Cost (ADR-0019, decision 13): an edit made here only moves the places
 * through `tr.mapping`, never reading the Y.Doc. A change from the Y.Doc
 * moves them through the difference of the two documents at once and marks
 * the places for one full recompute, which runs `COMMENT_ANCHOR_RECOMPUTE_DELAY`
 * after the first of a series; a new thread list recomputes in the next
 * microtask. Nothing runs when neither the document nor the list changed.
 */
const DocumentCommentAnchors = Extension.create<
  Record<string, never>,
  AnchorsStorage
>({
  name: "documentCommentAnchors",

  addStorage() {
    return { store: createStore() };
  },

  addProseMirrorPlugins() {
    const { store } = this.storage;

    return [
      new Plugin<PluginState>({
        key: pluginKey,
        state: {
          init: () => ({
            inputs: { threads: [], generation: null },
            activeId: null,
            positions: EMPTY_POSITIONS,
            decorations: DecorationSet.empty,
            pending: null,
          }),
          apply: (tr, value, oldState, newState) => {
            let next = value;
            const meta = tr.getMeta(pluginKey) as Meta | undefined;

            if (tr.docChanged && value.positions.size > 0) {
              const isRemote = isChangeOrigin(tr);
              const mapper: Mapper | null = isRemote
                ? getChangeMap(oldState.doc, newState.doc)
                : tr.mapping;
              const mapped =
                mapper === null
                  ? { positions: value.positions, hasCollapsed: false }
                  : mapPositions(value.positions, mapper);

              next = {
                ...next,
                positions: mapped.positions,
                pending: withMostUrgent(
                  next.pending,
                  isRemote || mapped.hasCollapsed ? "later" : null,
                ),
              };
            } else if (tr.docChanged && isChangeOrigin(tr)) {
              next = {
                ...next,
                pending: withMostUrgent(next.pending, "later"),
              };
            }

            if (meta?.type === "inputs") {
              if (!areInputsEqual(next.inputs, meta.inputs)) {
                next = {
                  ...next,
                  inputs: meta.inputs,
                  pending: "now",
                };
              }
            } else if (meta?.type === "active") {
              next = { ...next, activeId: meta.id };
            } else if (meta?.type === "resolved") {
              next = {
                ...next,
                positions: meta.positions,
                pending: null,
              };
            }

            if (
              next.positions !== value.positions ||
              next.activeId !== value.activeId
            ) {
              next = {
                ...next,
                decorations: buildDecorations(
                  newState.doc,
                  next.positions,
                  next.activeId,
                ),
              };
            }

            return next;
          },
        },
        props: {
          decorations: (state) => pluginKey.getState(state)?.decorations,
        },
        view: (view) => {
          let timer: null | ReturnType<typeof setTimeout> = null;
          let isMicrotaskQueued = false;
          let isDestroyed = false;

          const run = (): void => {
            const held = pluginKey.getState(view.state);

            if (isDestroyed || held === undefined || held.pending === null) {
              return;
            }

            if (timer !== null) {
              clearTimeout(timer);
              timer = null;
            }

            const positions = resolveAll(view.state, held.inputs);

            view.dispatch(
              view.state.tr
                .setMeta(pluginKey, {
                  type: "resolved",
                  positions,
                } satisfies Meta)
                .setMeta("addToHistory", false),
            );
          };

          store.attach(view);
          store.publish(
            pluginKey.getState(view.state)?.positions ?? EMPTY_POSITIONS,
          );

          return {
            update: (updated) => {
              const held = pluginKey.getState(updated.state);

              if (held === undefined) {
                return;
              }

              store.publish(held.positions);

              if (held.pending === "now" && !isMicrotaskQueued) {
                isMicrotaskQueued = true;
                queueMicrotask(() => {
                  isMicrotaskQueued = false;
                  run();
                });
              } else if (held.pending === "later" && timer === null) {
                timer = setTimeout(() => {
                  timer = null;
                  run();
                }, COMMENT_ANCHOR_RECOMPUTE_DELAY);
              }
            },
            destroy: () => {
              isDestroyed = true;
              store.attach(null);

              if (timer !== null) {
                clearTimeout(timer);
                timer = null;
              }
            },
          };
        },
      }),
    ];
  },
});

export { COMMENT_ANCHOR_RECOMPUTE_DELAY, DocumentCommentAnchors };
