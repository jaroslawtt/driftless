import { TaskItem } from "@tiptap/extension-list";

const EMPTY_ITEM_LABEL = "Empty checklist item";

// Tiptap's task item with two additions. Its checkbox is named by the item's
// own text, which is what a screen reader should announce. And Mod-Enter
// ticks or unticks the item under the caret, so the list can be checked off
// without leaving the text: the checkbox itself is reachable only by tabbing
// out of the editing flow.
const ChecklistItem = TaskItem.extend({
  addKeyboardShortcuts() {
    return {
      ...this.parent?.(),
      "Mod-Enter": (): boolean => {
        return this.editor.commands.command(({ state, tr, dispatch }) => {
          const { $from } = state.selection;

          for (let depth = $from.depth; depth > 0; depth -= 1) {
            const node = $from.node(depth);

            if (node.type.name === this.name) {
              if (dispatch) {
                tr.setNodeMarkup($from.before(depth), undefined, {
                  ...node.attrs,
                  checked: node.attrs["checked"] !== true,
                });
              }

              return true;
            }
          }

          return false;
        });
      },
    };
  },
}).configure({
  a11y: {
    checkboxLabel: (node) => node.textContent || EMPTY_ITEM_LABEL,
  },
});

export { ChecklistItem };
