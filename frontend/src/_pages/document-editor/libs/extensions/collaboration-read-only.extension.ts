import { isChangeOrigin } from "@tiptap/extension-collaboration";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Extension } from "@tiptap/react";

// A read-only collaborative editor changes only with the room (ADR-0010,
// decisions 4 and 8): a viewer's, or anyone's once the connection was
// refused for good. ProseMirror's `editable: false` stops typing but not a
// command, and with Collaboration whatever changes the editor's document
// goes into the Y.Doc and out to the server. This drops such a change
// before it happens; a change received from the Y.Doc (isChangeOrigin)
// passes, so the text stays live.
const CollaborationReadOnly = Extension.create({
  name: "collaborationReadOnly",

  addProseMirrorPlugins() {
    const { editor } = this;

    return [
      new Plugin({
        key: new PluginKey(this.name),
        filterTransaction: (transaction): boolean => {
          return (
            !transaction.docChanged ||
            editor.isEditable ||
            isChangeOrigin(transaction)
          );
        },
      }),
    ];
  },
});

export { CollaborationReadOnly };
