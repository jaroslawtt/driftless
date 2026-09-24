import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { Extension } from "@tiptap/react";

type EditedLabelOptions = {
  label: string;
};

const createLabelElement = (label: string): HTMLElement => {
  const element = document.createElement("p");

  element.className = "document-edited-label";
  element.setAttribute("contenteditable", "false");
  // Inside the text field it would be read as part of the document; the
  // article announces it as its description instead (DocumentBody).
  element.setAttribute("aria-hidden", "true");
  element.textContent = label;

  return element;
};

// "Edited 2 minutes ago" sits between the title and the first paragraph in
// the design, but it is not part of the document: it must not be typed into,
// selected as text, counted as words or saved. A widget decoration draws it
// after the first block without adding it to the document, and the element
// is marked contenteditable="false" so the caret never lands inside it.
const EditedLabel = Extension.create<EditedLabelOptions>({
  name: "editedLabel",

  addOptions() {
    return { label: "" };
  },

  addProseMirrorPlugins() {
    const { label } = this.options;

    return [
      new Plugin({
        key: new PluginKey(this.name),
        props: {
          decorations: (state): DecorationSet => {
            const firstBlock = state.doc.firstChild;

            if (firstBlock === null || label === "") {
              return DecorationSet.empty;
            }

            return DecorationSet.create(state.doc, [
              Decoration.widget(
                firstBlock.nodeSize,
                () => createLabelElement(label),
                { key: this.name, side: -1, ignoreSelection: true },
              ),
            ]);
          },
        },
      }),
    ];
  },
});

export { EditedLabel };
