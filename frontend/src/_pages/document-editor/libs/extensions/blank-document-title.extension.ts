import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Extension } from "@tiptap/react";
import { hasRemoteChange } from "../helpers/has-remote-change.helper";
import { isDocumentBlank } from "../helpers/helpers";

// A blank document always starts with an empty title. Select-all and delete
// leaves ProseMirror's default document, one empty paragraph, which has no
// title to type into, no "Untitled" hint and a name that no longer follows
// what is typed. When an edit leaves the text blank and its first line is
// not a level-1 heading, this turns that line back into one and, if it is
// the only line, adds the empty paragraph under it: the shape a new document
// opens with. The caret stays where it was, now in the title. Undo takes the
// whole edit back, since ProseMirror's history groups an appended
// transaction with the one that caused it.
//
// It acts only on a blank document, so a title turned into a paragraph on
// purpose in a document with text is left alone, and only on this editor's
// own edits (hasRemoteChange): a blank document received from another
// client already comes with the title that client's editor restored.
const BlankDocumentTitle = Extension.create({
  name: "blankDocumentTitle",

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey(this.name),
        appendTransaction: (transactions, _oldState, newState) => {
          const { doc, schema } = newState;
          const firstBlock = doc.firstChild;
          const heading = schema.nodes["heading"];
          const paragraph = schema.nodes["paragraph"];

          if (
            !transactions.some((transaction) => transaction.docChanged) ||
            hasRemoteChange(transactions) ||
            firstBlock === null ||
            heading === undefined ||
            paragraph === undefined ||
            !isDocumentBlank(doc) ||
            (firstBlock.type === heading && firstBlock.attrs["level"] === 1)
          ) {
            return null;
          }

          const transaction = newState.tr.setNodeMarkup(0, heading, {
            level: 1,
          });

          return doc.childCount === 1
            ? transaction.insert(
                transaction.mapping.map(firstBlock.nodeSize),
                paragraph.create(),
              )
            : transaction;
        },
      }),
    ];
  },
});

export { BlankDocumentTitle };
