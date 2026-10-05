import {
  type EditorState,
  TextSelection,
  type Transaction,
} from "@tiptap/pm/state";
import { Extension } from "@tiptap/react";
import { isInDocumentTitle } from "../helpers/helpers";

// The meta a deletion may carry that the replacement keeps: ProseMirror's
// cut marks its transaction with uiEvent "cut", and history reads
// addToHistory.
const KEPT_META_KEYS = ["uiEvent", "addToHistory"] as const;

// Whether the selection starts at the title's first position and ends in
// a block below it: the selection whose deletion takes the title away.
const isSelectionFromTitleStart = (
  state: EditorState,
): state is EditorState & { selection: TextSelection } => {
  const { selection, doc } = state;

  return (
    selection instanceof TextSelection &&
    isInDocumentTitle(doc, selection.from) &&
    selection.$from.parentOffset === 0 &&
    selection.$to.index(0) > 0
  );
};

// The same deletion with the title kept: the selection deleted as a range,
// the rest of its last line joined to the title, the caret where the
// selection started. Null when the transaction is not that deletion.
const getTitleKeepingDeletion = (
  state: EditorState,
  transaction: Transaction,
): null | Transaction => {
  if (
    !transaction.docChanged ||
    transaction.before !== state.doc ||
    !isSelectionFromTitleStart(state) ||
    !transaction.doc.eq(state.tr.deleteSelection().doc)
  ) {
    return null;
  }

  const { from, to } = state.selection;
  const replacement = state.tr.delete(from, to);

  replacement.setSelection(TextSelection.create(replacement.doc, from));

  for (const key of KEPT_META_KEYS) {
    const value: unknown = transaction.getMeta(key);

    if (value !== undefined) {
      replacement.setMeta(key, value);
    }
  }

  return transaction.scrolledIntoView
    ? replacement.scrollIntoView()
    : replacement;
};

// Backspace, Delete and cut with a selection from the start of the title
// into the text below keep the title. All three delete the selection with
// ProseMirror's deleteSelection, which also removes the whole blocks the
// range touches: a selection into a list item took the title away with the
// list's start, and the list became the first line. Here the selection is
// deleted as a range instead (tr.delete, as DocumentTitleEnter does), which
// keeps the node the range starts in — the title, a heading of its level —
// and joins the rest of the selection's last line to it. One transaction,
// so Undo takes it back in one step.
//
// It sits where every transaction passes on its way to the editor
// (Tiptap's dispatchTransaction), not on the keys: cut is ProseMirror's own
// DOM handler, which writes the clipboard and then dispatches the
// deletion, and a key handler would not see it. It replaces only a
// transaction whose result is exactly deleteSelection's on that selection;
// typing or pasting over it already keeps the title (they replace the
// range with text, which needs the heading to hold it), and a selection
// inside the title, below it, or of the whole document (select-all, then
// BlankDocumentTitle) is left as it is.
const DocumentTitleDelete = Extension.create({
  name: "documentTitleDelete",

  dispatchTransaction({ transaction, next }) {
    next(
      getTitleKeepingDeletion(this.editor.state, transaction) ?? transaction,
    );
  },
});

export { DocumentTitleDelete };
