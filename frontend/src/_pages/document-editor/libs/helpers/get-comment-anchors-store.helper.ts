import { type Editor } from "@tiptap/react";
import { type ResolvedCommentAnchor } from "./resolve-comment-anchor.helper";

// The threads the editor draws anchors for (ADR-0019, decision 2).
type CommentAnchorThread = {
  id: string;
  // The generation the thread was made in.
  generation: string;
  anchor: { start: string; end: string };
};

type CommentAnchorInputs = {
  threads: readonly CommentAnchorThread[];
  // The page's generation, null before the first ticket named it: a thread
  // is then never detached for its generation.
  generation: null | string;
};

type CommentAnchorPositions = ReadonlyMap<string, ResolvedCommentAnchor>;

// What the page reads from and tells the DocumentCommentAnchors extension.
// It lives in the extension's storage, per editor. This file holds only
// types and the accessor, so the panel does not load the extension.
type CommentAnchorsStore = {
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => CommentAnchorPositions;
  // The thread whose text holds `position` (from its start up to, not
  // including, its end; the shortest one, then the lowest id), or null.
  getThreadAt: (position: number) => null | string;
  // The open threads and the page's generation. The same list again does
  // nothing.
  setThreads: (inputs: CommentAnchorInputs) => void;
  // The thread shown as current (drawn stronger in the text).
  setActive: (id: null | string) => void;
};

const isStorage = (value: unknown): value is { store: CommentAnchorsStore } => {
  return typeof value === "object" && value !== null && "store" in value;
};

// Null for an editor without the extension (no collaboration), a destroyed
// one, and anything that is not a Tiptap editor.
const getCommentAnchorsStore = (
  editor: Editor | null,
): CommentAnchorsStore | null => {
  const storage: unknown = editor?.storage;

  if (typeof storage !== "object" || storage === null) {
    return null;
  }

  const held: unknown = Reflect.get(storage, "documentCommentAnchors");

  return isStorage(held) ? held.store : null;
};

export {
  type CommentAnchorInputs,
  type CommentAnchorPositions,
  type CommentAnchorsStore,
  type CommentAnchorThread,
  getCommentAnchorsStore,
};
