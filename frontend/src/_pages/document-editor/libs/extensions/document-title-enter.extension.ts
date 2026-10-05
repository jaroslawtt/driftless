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
// It acts when the title is not empty and the caret, or the start of a
// selection that ends inside the title, is at the title's first position;
// the selected text is deleted first, as Enter does. Elsewhere Enter keeps
// ProseMirror's behaviour, which already keeps the title first: in the
// middle it splits the heading in two, at the end it adds a paragraph
// under it. An empty title is left to that behaviour and BlankDocumentTitle.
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
        // The title's text runs from 1 to here. A selection that ends
        // before it leaves some of the title, so an empty title, where
        // the caret is at 1 and so is the end, is never handled here.
        const titleEnd = (title?.nodeSize ?? 0) - 1;

        if (
          !(selection instanceof TextSelection) ||
          title === null ||
          paragraph === undefined ||
          !isInDocumentTitle(doc, selection.from) ||
          selection.$from.parentOffset !== 0 ||
          selection.to >= titleEnd
        ) {
          return false;
        }

        const transaction = state.tr.deleteSelection();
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
