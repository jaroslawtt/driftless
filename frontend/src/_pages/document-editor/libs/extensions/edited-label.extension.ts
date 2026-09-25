import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { type Editor, Extension } from "@tiptap/react";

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

// The label the widget draws, in the plugin's state: setEditedLabel changes
// it after the page was drawn ("Edited just now" once this tab saved).
const editedLabelKey = new PluginKey<string>("editedLabel");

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
    const { label: initialLabel } = this.options;

    return [
      new Plugin<string>({
        key: editedLabelKey,
        state: {
          init: (): string => initialLabel,
          apply: (transaction, label): string => {
            const next: unknown = transaction.getMeta(editedLabelKey);

            return typeof next === "string" ? next : label;
          },
        },
        props: {
          decorations: (state): DecorationSet => {
            const firstBlock = state.doc.firstChild;
            const label = editedLabelKey.getState(state) ?? "";

            if (firstBlock === null || label === "") {
              return DecorationSet.empty;
            }

            return DecorationSet.create(state.doc, [
              Decoration.widget(
                firstBlock.nodeSize,
                () => createLabelElement(label),
                // The key names the label, so a new label draws a new
                // element instead of keeping the old one.
                {
                  key: `${this.name}:${label}`,
                  side: -1,
                  ignoreSelection: true,
                },
              ),
            ]);
          },
        },
      }),
    ];
  },
});

// Changes the label without touching the document: the transaction changes
// no content, so it is neither an edit to save nor a step to undo.
const setEditedLabel = (editor: Editor, label: string): void => {
  if (editedLabelKey.getState(editor.state) === label) {
    return;
  }

  editor.view.dispatch(
    editor.state.tr
      .setMeta(editedLabelKey, label)
      .setMeta("addToHistory", false),
  );
};

export { EditedLabel, setEditedLabel };
