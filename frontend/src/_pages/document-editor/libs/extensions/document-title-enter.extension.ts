import { TextSelection } from "@tiptap/pm/state";
import { Extension } from "@tiptap/react";
import { isInDocumentTitle } from "../helpers/helpers";

// Enter at the start of the title adds an empty line under it and moves the
// caret there. ProseMirror's own Enter splits the heading at the caret and
// turns the empty half in front into a paragraph, so the line would go
// above the title: the title would stop being the first line, the backend
// would take the document's name from a later heading, and the "/" menu
// (kept out of the title) would open in it.
//
// It acts when the caret, or the start of a selection, is at the title's
// first position. A selection is deleted first, as Enter does, wherever it
// ends; ProseMirror's Enter would then put the line above the title too, or,
// for a selection that reaches into the text below, leave no heading at
// all. Elsewhere Enter keeps ProseMirror's behaviour, which already keeps
// the title first: in the middle it splits the heading in two, at the end
// it adds a paragraph under it. The caret in an empty title is left to that
// behaviour and BlankDocumentTitle.
// One transaction, so Undo takes the line back and returns the caret.
const DocumentTitleEnter = Extension.create({
  name: "documentTitleEnter",

  addKeyboardShortcuts() {
    return {
      Enter: ({ editor }): boolean => {
        const { state } = editor;
        const { selection, doc, schema } = state;
        const title = doc.firstChild;
        const paragraph = schema.nodes["paragraph"];

        if (
          !(selection instanceof TextSelection) ||
          title === null ||
          paragraph === undefined ||
          !isInDocumentTitle(doc, selection.from) ||
          selection.$from.parentOffset !== 0 ||
          (selection.empty && title.content.size === 0)
        ) {
          return false;
        }

        // The selection is deleted as a range, not with deleteSelection:
        // that one also removes the whole blocks the range touches, so a
        // selection into a list would take the title away with them. A
        // range delete keeps the node it starts in, the title, and the rest
        // of the line the selection ends in joins it.
        const transaction = state.tr.delete(selection.from, selection.to);
        const lineStart = transaction.doc.child(0).nodeSize;

        transaction
          .insert(lineStart, paragraph.create())
          .setSelection(TextSelection.create(transaction.doc, lineStart + 1))
          .scrollIntoView();
        editor.view.dispatch(transaction);

        return true;
      },
    };
  },
});

export { DocumentTitleEnter };
