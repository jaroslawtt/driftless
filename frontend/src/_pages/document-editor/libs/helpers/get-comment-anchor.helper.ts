import {
  type DocumentCommentThreadCreateRequestDto,
  encodeCollaborationState,
} from "@shared/index";
import { type Editor } from "@tiptap/react";
import {
  absolutePositionToRelativePosition,
  ySyncPluginKey,
} from "@tiptap/y-tiptap";
import { encodeRelativePosition, type XmlFragment } from "yjs";
import { isInDocumentTitle } from "./is-in-document-title.helper";

// What a thread is made on (ADR-0019, decision 2): two Yjs relative
// positions, which follow the text as it is edited, and the selected text as
// the author saw it.
type CommentAnchor = Pick<
  DocumentCommentThreadCreateRequestDto,
  "anchor" | "quote"
>;

// Matches documentCommentQuoteValidationSchema (DocumentCommentLimit).
const QUOTE_MAX_CODE_POINTS = 200;
const ELLIPSIS = "…";

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

// At most `maxLength` code points, cut on a grapheme boundary, the last one
// being the ellipsis when anything was cut.
const getQuote = (text: string): string => {
  if (Array.from(text).length <= QUOTE_MAX_CODE_POINTS) {
    return text;
  }

  const limit = QUOTE_MAX_CODE_POINTS - 1;
  let length = 0;
  let end = 0;

  for (const { index, segment } of graphemes.segment(text)) {
    length += Array.from(segment).length;

    if (length > limit) {
      break;
    }

    end = index + segment.length;
  }

  return `${text.slice(0, end)}${ELLIPSIS}`;
};

type SyncState = {
  type: XmlFragment;
  binding: {
    mapping: Parameters<typeof absolutePositionToRelativePosition>[2];
  };
};

/**
 * The anchor of a new comment thread from the editor's current selection, or
 * `null` when there is none to make: the selection is empty, is (or reaches)
 * the document's title, holds no text, or the editor has no Yjs binding.
 * Positions go through y-tiptap's own mapping (the same one it draws remote
 * carets with), so they are positions in the Y.Doc and survive later edits.
 * The quote is the selected text on one line, control characters dropped,
 * cut to 200 code points on a grapheme.
 */
const getCommentAnchor = (editor: Editor): CommentAnchor | null => {
  const { doc, selection } = editor.state;
  const { from, to } = selection;

  if (selection.empty || isInDocumentTitle(doc, from)) {
    return null;
  }

  if (isInDocumentTitle(doc, to)) {
    return null;
  }

  const sync = ySyncPluginKey.getState(editor.state) as SyncState | undefined;

  if (sync?.type === undefined || sync.binding === undefined) {
    return null;
  }

  const quote = getQuote(
    doc
      .textBetween(from, to, " ", " ")
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u001f\u007f-\u009f]/gu, " ")
      .replace(/\s+/gu, " ")
      .trim(),
  );

  if (quote === "") {
    return null;
  }

  const encode = (position: number): string => {
    return encodeCollaborationState(
      encodeRelativePosition(
        absolutePositionToRelativePosition(
          position,
          sync.type,
          sync.binding.mapping,
        ),
      ),
    );
  };

  return { anchor: { start: encode(from), end: encode(to) }, quote };
};

export { type CommentAnchor, getCommentAnchor };
