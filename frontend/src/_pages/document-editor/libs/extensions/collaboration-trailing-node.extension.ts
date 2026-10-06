import { skipTrailingNodeMeta } from "@tiptap/extensions";
import { Plugin, PluginKey, type Transaction } from "@tiptap/pm/state";
import { Extension } from "@tiptap/react";
import { hasRemoteChange } from "../helpers/has-remote-change.helper";

// StarterKit's TrailingNode for a collaborative editor (ADR-0010,
// decision 13): the empty paragraph that keeps a line to type below a last
// block that is not a paragraph (a divider, a table, a list…). StarterKit's
// own adds it on any transaction, a received change and a click included,
// so two clients receiving one change would each add a paragraph, and the
// Y.Doc would merge both. This one adds it only after an edit of this
// editor's own (a batch with a changed document and no received change):
// the paragraph goes into the Y.Doc with the edit that called for it, and
// the others receive both together. A stored document comes with the
// paragraph already (the server builds it in, decision 6).
const CollaborationTrailingNode = Extension.create({
  name: "collaborationTrailingNode",

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey(this.name),
        appendTransaction: (
          transactions,
          _oldState,
          newState,
        ): null | Transaction => {
          const { doc, schema, tr } = newState;
          const paragraph = schema.nodes["paragraph"];

          if (
            paragraph === undefined ||
            !transactions.some((transaction) => transaction.docChanged) ||
            hasRemoteChange(transactions) ||
            transactions.some((transaction) => {
              return Boolean(transaction.getMeta(skipTrailingNodeMeta));
            }) ||
            doc.lastChild?.type === paragraph
          ) {
            return null;
          }

          return tr.insert(doc.content.size, paragraph.create());
        },
      }),
    ];
  },
});

export { CollaborationTrailingNode };
