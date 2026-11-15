import { decodeCollaborationState } from "@shared/index";
import { type EditorState } from "@tiptap/pm/state";
import {
  relativePositionToAbsolutePosition,
  ySyncPluginKey,
} from "@tiptap/y-tiptap";
import { decodeRelativePosition, type XmlFragment } from "yjs";

// Why a thread has no place in the text (ADR-0019, decision 2).
const CommentDetachedReason = {
  // Both ends are found and the text between them is gone.
  DELETED: "deleted",
  // An end is not found: its element has not arrived, the edit was lost, or
  // a whole block or table cell holding it was deleted.
  UNAVAILABLE: "unavailable",
  // The thread was made in an earlier generation of the document.
  RESTORED: "restored",
} as const;

type CommentDetachedReasonValue =
  (typeof CommentDetachedReason)[keyof typeof CommentDetachedReason];

type ResolvedCommentAnchor =
  | { status: "attached"; from: number; to: number }
  | { status: "detached"; reason: CommentDetachedReasonValue };

type SyncState = {
  type: XmlFragment;
  binding: {
    mapping: Parameters<typeof relativePositionToAbsolutePosition>[3];
  };
};

const unavailable = {
  status: "detached",
  reason: CommentDetachedReason.UNAVAILABLE,
} as const satisfies ResolvedCommentAnchor;

/**
 * The inverse of `getCommentAnchor`: where a thread's two relative positions
 * are in the editor's document now. `null` when the editor has no Yjs binding
 * (nothing can be drawn). A position that does not decode, or that Yjs or
 * y-tiptap cannot place (`null`), or that lies outside the document, makes
 * the thread `unavailable`; both ends placed with `start >= end` is
 * `deleted`. The probe of ADR-0019 shows a whole deleted block gives `null`
 * ends, not an empty range.
 */
const resolveCommentAnchor = (
  state: EditorState,
  anchor: { start: string; end: string },
): ResolvedCommentAnchor | null => {
  const sync = ySyncPluginKey.getState(state) as SyncState | undefined;

  if (sync?.type === undefined || sync.binding === undefined) {
    return null;
  }

  return resolveWith(sync, state.doc.content.size, anchor);
};

const resolveWith = (
  sync: SyncState,
  size: number,
  anchor: { start: string; end: string },
): ResolvedCommentAnchor => {
  const ydoc = sync.type.doc;

  if (ydoc === null) {
    return unavailable;
  }

  try {
    const place = (encoded: string): null | number => {
      return relativePositionToAbsolutePosition(
        ydoc,
        sync.type,
        decodeRelativePosition(decodeCollaborationState(encoded)),
        sync.binding.mapping,
      );
    };
    const from = place(anchor.start);
    const to = place(anchor.end);

    if (
      from === null ||
      to === null ||
      from < 0 ||
      to > size ||
      !Number.isFinite(from + to)
    ) {
      return unavailable;
    }

    if (from >= to) {
      return { status: "detached", reason: CommentDetachedReason.DELETED };
    }

    return { status: "attached", from, to };
  } catch {
    return unavailable;
  }
};

export {
  CommentDetachedReason,
  type CommentDetachedReasonValue,
  resolveCommentAnchor,
  type ResolvedCommentAnchor,
};
