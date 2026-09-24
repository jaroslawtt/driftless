import { TaskItem } from "@tiptap/extension-list";
import { type NodeView } from "@tiptap/pm/view";
import { type NodeViewRendererProps } from "@tiptap/react";

const EMPTY_ITEM_LABEL = "Empty checklist item";

// Tiptap's task item with three changes.
//
// - Its checkbox is named by the item's own text, which is what a screen
//   reader should announce.
// - Ticking the checkbox leaves focus on it. Tiptap's handler focuses the
//   editor after every change, so a keyboard user who pressed Space was
//   thrown back into the text. Our capture listener on the item handles the
//   change first and stops it before Tiptap's listener on the checkbox runs.
//   And the node view tells ProseMirror to leave the checkbox's own events
//   alone (stopEvent), so Space on it is not typed into the document.
// - Mod-Enter ticks or unticks the item under the caret, so the list can be
//   checked off without leaving the text.
const ChecklistItem = TaskItem.extend({
  addNodeView() {
    const renderParent = this.parent?.();

    if (renderParent === undefined || renderParent === null) {
      return null;
    }

    return (props: NodeViewRendererProps): NodeView => {
      const nodeView = renderParent(props);
      const { dom } = nodeView;
      const checkbox =
        dom instanceof HTMLElement
          ? dom.querySelector<HTMLInputElement>("input[type=checkbox]")
          : null;

      const handleChange = (event: Event): void => {
        if (checkbox === null || event.target !== checkbox) {
          return;
        }

        event.stopPropagation();

        const { editor, getPos } = props;
        const position = getPos();
        const current =
          position === undefined ? null : editor.state.doc.nodeAt(position);

        if (!editor.isEditable || position === undefined || current === null) {
          checkbox.checked = !checkbox.checked;

          return;
        }

        editor.view.dispatch(
          editor.state.tr.setNodeMarkup(position, undefined, {
            ...current.attrs,
            checked: checkbox.checked,
          }),
        );
      };

      dom.addEventListener("change", handleChange, true);

      return {
        ...nodeView,
        stopEvent: (event: Event): boolean => {
          return checkbox !== null && event.target === checkbox;
        },
        destroy: (): void => {
          dom.removeEventListener("change", handleChange, true);
          nodeView.destroy?.();
        },
      };
    };
  },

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
