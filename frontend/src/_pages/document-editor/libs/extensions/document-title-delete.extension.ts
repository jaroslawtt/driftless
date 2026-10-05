import { isHistoryTransaction } from "@tiptap/pm/history";
import {
  type EditorState,
  TextSelection,
  type Transaction,
} from "@tiptap/pm/state";
import { Extension, isiOS, isMacOS } from "@tiptap/react";
import { isInDocumentTitle } from "../helpers/helpers";

// The keys whose default (Tiptap's core keymap) starts with deleteSelection,
// on every platform and, as there, on macOS and iOS only.
const DELETE_KEYS = [
  "Backspace",
  "Mod-Backspace",
  "Shift-Backspace",
  "Delete",
  "Mod-Delete",
] as const;
const MAC_DELETE_KEYS = [
  "Ctrl-h",
  "Alt-Backspace",
  "Ctrl-d",
  "Ctrl-Alt-Backspace",
  "Alt-Delete",
  "Alt-d",
] as const;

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

// The selection deleted as a range (tr.delete, as DocumentTitleEnter
// does): the node the range starts in — the title, a heading of its level —
// stays, the rest of the selection's last line joins it, and the caret is
// where the selection started.
const deleteFromTitleStart = (
  state: EditorState & { selection: TextSelection },
): Transaction => {
  const { from, to } = state.selection;
  const transaction = state.tr.delete(from, to);

  return transaction
    .setSelection(TextSelection.create(transaction.doc, from))
    .scrollIntoView();
};

// ProseMirror's cut, rebuilt with the title kept: its own transaction is
// deleteSelection, marked uiEvent "cut", scrolled into view, and nothing
// else. Null for anything that is not that transaction — an undo or redo,
// a remote change, any transaction with meta this does not own.
const getTitleKeepingCut = (
  state: EditorState,
  transaction: Transaction,
): null | Transaction => {
  if (
    transaction.getMeta("uiEvent") !== "cut" ||
    isHistoryTransaction(transaction) ||
    transaction.before !== state.doc ||
    !isSelectionFromTitleStart(state) ||
    !transaction.doc.eq(state.tr.deleteSelection().doc)
  ) {
    return null;
  }

  const replacement = deleteFromTitleStart(state).setMeta("uiEvent", "cut");

  return transaction.storedMarksSet
    ? replacement.setStoredMarks(transaction.storedMarks)
    : replacement;
};

// Backspace, Delete and cut with a selection from the start of the title
// into the text below keep the title. All three delete the selection with
// ProseMirror's deleteSelection, which also removes the whole blocks the
// range touches: a selection into a list item took the title away with the
// list's start, and the list became the first line. Here the selection is
// deleted as a range instead (deleteFromTitleStart). One transaction, so
// Undo takes it back in one step.
//
// Only local input is replaced. The delete keys get their own shortcuts,
// above the core keymap, which act only on that selection. Cut is
// ProseMirror's DOM handler, which writes the clipboard and then
// dispatches the deletion, so no key handler sees it: its transaction is
// swapped where transactions pass on their way to the editor (Tiptap's
// dispatchTransaction), recognised by uiEvent "cut". Undo and redo, and
// changes from elsewhere (a collaboration plugin's), pass untouched even
// when their result looks the same. Typing or pasting over the selection
// already keeps the title (they replace the range with text, which needs
// the heading to hold it); select-all is left to BlankDocumentTitle.
const DocumentTitleDelete = Extension.create({
  name: "documentTitleDelete",
  priority: 1000,

  addKeyboardShortcuts() {
    const deleteSelection = (): boolean => {
      const { state, view } = this.editor;

      if (!isSelectionFromTitleStart(state)) {
        return false;
      }

      view.dispatch(deleteFromTitleStart(state));

      return true;
    };
    const keys = [
      ...DELETE_KEYS,
      ...(isMacOS() || isiOS() ? MAC_DELETE_KEYS : []),
    ];

    return Object.fromEntries(keys.map((key) => [key, deleteSelection]));
  },

  dispatchTransaction({ transaction, next }) {
    next(getTitleKeepingCut(this.editor.state, transaction) ?? transaction);
  },
});

export { DocumentTitleDelete };
